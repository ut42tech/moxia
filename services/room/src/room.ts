import { DurableObject } from 'cloudflare:workers';
import { encodeServerMessage, parseClientMessage, PROTOCOL_VERSION } from '@moxia/protocol';
import {
  readRoomUser,
  type NewRoom,
  type RoomRpc,
  type RoomUser,
  type RoomWiring,
} from '@moxia/protocol/rpc';
import { RoomRecord } from './room-record';
import { agentStub } from './stubs';

/** Who is on a socket; api sends the user from the room ticket (ADR 0012). */
type Attachment = RoomUser;

/**
 * One Durable Object per room (ADR 0010), named by the room's id. It is the only writer of
 * the room's row (ADR 0024); every RPC takes the id rather than reading its own name.
 */
export class Room extends DurableObject<Env> implements RoomRpc {
  private readonly record = new RoomRecord(this.env.DB);

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('expected a WebSocket upgrade', { status: 426 });
    }
    const user = readRoomUser(request.headers);
    if (user === null) return new Response('missing user', { status: 400 });
    const { 0: client, 1: server } = new WebSocketPair();
    // Best effort, before the socket exists: the list's order must never block a join.
    await this.record.touch(user.roomId, Date.now()).catch((error: unknown) => {
      console.error('could not mark the room active', error);
    });
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(user satisfies Attachment);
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

  async create(room: NewRoom): Promise<void> {
    await this.record.create(room);
  }

  async rename(id: string, title: string): Promise<void> {
    await this.record.rename(id, title);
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
