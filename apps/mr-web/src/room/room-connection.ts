import {
  encodeClientMessage,
  parseServerMessage,
  PROTOCOL_VERSION,
  type AgentOutputMessage,
  type CaptionMessage,
  type ClientMessage,
  type HeadMessage,
  type ItemMessage,
  type ItemRemovedMessage,
  type Participant,
} from '@moxia/protocol';
import { fetchRoomTicket } from '../session/room-ticket';

type Options = {
  api: string;
  token: string;
  roomId: string;
  fetchFn?: typeof fetch;
  /** Opens the WebSocket; tests pass a stand-in. */
  socket?: (url: string) => WebSocket;
};

/**
 * One client's connection to its room (ADR 0014), without rendering: a ticket, the
 * WebSocket, `hello`, then the room's messages. It stays in mr-web until a second app needs
 * it (architecture: `room-client`).
 */
export class RoomConnection {
  private ws: WebSocket | null = null;
  /** This connection's entry in the participants list, from `welcome`. */
  connectionId: string | null = null;
  private readonly headListeners = new Set<(msg: HeadMessage) => void>();
  private readonly itemListeners = new Set<(msg: ItemMessage) => void>();
  private readonly itemRemovedListeners = new Set<(msg: ItemRemovedMessage) => void>();
  private readonly participantListeners = new Set<(participants: Participant[]) => void>();
  private readonly closedListeners = new Set<(code: number) => void>();
  private readonly captionListeners = new Set<(msg: CaptionMessage) => void>();
  private readonly agentOutputListeners = new Set<(msg: AgentOutputMessage) => void>();

  constructor(private readonly opts: Options) {}

  /**
   * Resolves when the room has welcomed this client; rejects on an error, a close or another
   * first message before that. Call once.
   */
  async connect(): Promise<void> {
    if (this.ws !== null) throw new Error('RoomConnection.connect() was already called');
    const { api, token, roomId, fetchFn = fetch, socket = (url) => new WebSocket(url) } = this.opts;
    const ticket = await fetchRoomTicket(api, token, roomId, fetchFn);
    const ws = socket(
      `${api.replace(/^http/, 'ws')}/rooms/${roomId}/connect?ticket=${encodeURIComponent(ticket)}`,
    );
    this.ws = ws;
    await new Promise<void>((resolve, reject) => {
      let welcomed = false;
      ws.onopen = () => ws.send(encodeClientMessage({ type: 'hello', protocol: PROTOCOL_VERSION }));
      ws.onerror = () => {
        if (!welcomed) reject(new Error('WebSocket error'));
      };
      // After welcome, a close (or an error, which is followed by one) means the connection
      // is gone; there is no reconnect yet, so consumers are told.
      ws.onclose = (e: CloseEvent) => {
        if (!welcomed) {
          reject(new Error(`closed before welcome: ${e.code}`));
          return;
        }
        for (const listener of this.closedListeners) listener(e.code);
      };
      ws.onmessage = (e: MessageEvent) => {
        const msg = parseServerMessage(String(e.data));
        if (!welcomed) {
          if (msg?.type !== 'welcome') {
            ws.close();
            reject(new Error(`unexpected first message: ${String(e.data)}`));
            return;
          }
          welcomed = true;
          this.connectionId = msg.connectionId;
          resolve();
          return;
        }
        if (msg?.type === 'participants') {
          for (const listener of this.participantListeners) listener(msg.participants);
        } else if (msg?.type === 'head') {
          for (const listener of this.headListeners) listener(msg);
        } else if (msg?.type === 'item') {
          for (const listener of this.itemListeners) listener(msg);
        } else if (msg?.type === 'caption') {
          for (const listener of this.captionListeners) listener(msg);
        } else if (msg?.type === 'agent-output') {
          for (const listener of this.agentOutputListeners) listener(msg);
        } else if (msg?.type === 'item-removed') {
          for (const listener of this.itemRemovedListeners) listener(msg);
        }
      };
    });
  }

  /**
   * Sends a message to the room. Dropped while the socket is not open: poses are sent again
   * soon, and there is no reconnect yet.
   */
  send(msg: Exclude<ClientMessage, { type: 'hello' }>): void {
    if (this.ws?.readyState !== 1 /* OPEN */) return;
    this.ws.send(encodeClientMessage(msg));
  }

  /**
   * Sends voiced microphone audio (16 kHz Int16 PCM, spec 0005) as a binary frame. Dropped
   * while the socket is not open, like `send`.
   */
  sendAudio(pcm: ArrayBuffer): void {
    if (this.ws?.readyState !== 1 /* OPEN */) return;
    this.ws.send(pcm);
  }

  /** Called with every caption in the room, the user's own included. Returns an unsubscribe. */
  onCaption(listener: (msg: CaptionMessage) => void): () => void {
    this.captionListeners.add(listener);
    return () => this.captionListeners.delete(listener);
  }

  /** Called with the agent's output for this user (spec 0009). Returns an unsubscribe. */
  onAgentOutput(listener: (msg: AgentOutputMessage) => void): () => void {
    this.agentOutputListeners.add(listener);
    return () => this.agentOutputListeners.delete(listener);
  }

  /** Called with another participant's head pose. Returns an unsubscribe. */
  onHead(listener: (msg: HeadMessage) => void): () => void {
    this.headListeners.add(listener);
    return () => this.headListeners.delete(listener);
  }

  /** Called with the shared item's state. Returns an unsubscribe. */
  onItem(listener: (msg: ItemMessage) => void): () => void {
    this.itemListeners.add(listener);
    return () => this.itemListeners.delete(listener);
  }

  /** Called when a panel is deleted from the space (spec 0011). Returns an unsubscribe. */
  onItemRemoved(listener: (msg: ItemRemovedMessage) => void): () => void {
    this.itemRemovedListeners.add(listener);
    return () => this.itemRemovedListeners.delete(listener);
  }

  /** Called with everyone in the room on each join, leave and space change. Returns an unsubscribe. */
  onParticipants(listener: (participants: Participant[]) => void): () => void {
    this.participantListeners.add(listener);
    return () => this.participantListeners.delete(listener);
  }

  /** Called with the close code when the connection drops after welcome. Returns an unsubscribe. */
  onClosed(listener: (code: number) => void): () => void {
    this.closedListeners.add(listener);
    return () => this.closedListeners.delete(listener);
  }

  close(): void {
    this.ws?.close();
  }
}
