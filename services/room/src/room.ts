import { DurableObject } from 'cloudflare:workers';
import { encodeServerMessage, parseClientMessage, PROTOCOL_VERSION } from '@moxia/protocol';
import type { RoomRpc, RoomWiring } from '@moxia/protocol/rpc';
import { agentStub } from './stubs';

/** Who is on a socket; api sends the user from the room ticket (ADR 0012). */
type Attachment = { roomId: string; userId: string; name: string };

/** One Durable Object per room (ADR 0010). For now it only answers the handshake. */
export class Room extends DurableObject<Env> implements RoomRpc {
  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('expected a WebSocket upgrade', { status: 426 });
    }
    const roomId = request.headers.get('x-room-id') ?? '';
    const userId = request.headers.get('x-user-id');
    if (!userId) return new Response('missing user', { status: 400 });
    const name = decodeURIComponent(request.headers.get('x-user-name') ?? '');
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ roomId, userId, name } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    // Frames queued behind one that closed the socket are still delivered; drop them.
    if (ws.readyState !== WebSocket.OPEN) return;
    const msg = typeof data === 'string' ? parseClientMessage(data) : null;
    if (msg?.type !== 'hello') {
      ws.close(1008, 'invalid message');
      return;
    }
    const { roomId } = ws.deserializeAttachment() as Attachment;
    ws.send(encodeServerMessage({ type: 'welcome', protocol: PROTOCOL_VERSION, roomId }));
  }

  async pong(): Promise<'pong'> {
    return 'pong';
  }

  async checkWiring(selfName: string): Promise<RoomWiring> {
    const agent = agentStub(this.env, 'wiring');
    const [ping, roundTrip] = await Promise.allSettled([agent.ping(), agent.pingRoom(selfName)]);
    return {
      room: true,
      agent: ping.status === 'fulfilled' && ping.value === 'pong',
      roundTrip: roundTrip.status === 'fulfilled' && roundTrip.value === 'pong',
    };
  }
}
