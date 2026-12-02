import { parseServerMessage, PROTOCOL_VERSION, type Participant } from '@moxia/protocol';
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
  private readonly participantListeners = new Set<(participants: Participant[]) => void>();
  private readonly closedListeners = new Set<(code: number) => void>();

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
      ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', protocol: PROTOCOL_VERSION }));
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
          resolve();
          return;
        }
        if (msg?.type === 'participants') {
          for (const listener of this.participantListeners) listener(msg.participants);
        }
      };
    });
  }

  /** Called with everyone in the room on each join and leave. Returns an unsubscribe. */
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
