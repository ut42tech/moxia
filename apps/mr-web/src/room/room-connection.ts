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

  constructor(private readonly opts: Options) {}

  /** Resolves when the room has welcomed this client; rejects on an error or another first message. */
  async connect(): Promise<void> {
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

  close(): void {
    this.ws?.close();
  }
}
