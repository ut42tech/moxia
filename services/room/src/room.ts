import { DurableObject } from 'cloudflare:workers';
import {
  encodeServerMessage,
  parseClientMessage,
  PROTOCOL_VERSION,
  type ClientMessage,
  type ItemState,
  type Participant,
  type ServerMessage,
} from '@moxia/protocol';
import {
  readRoomUser,
  type NewRoom,
  type RoomRpc,
  type RoomUser,
  type RoomWiring,
} from '@moxia/protocol/rpc';
import { RoomRecord } from './room-record';
import { TestObject } from './test-object';
import { agentStub } from './stubs';

/**
 * Who is on a socket: the user api sent from the room ticket (ADR 0012), this connection's
 * id, whether it has said hello, and the shared-space UUID it reported (ADR 0003). Only
 * joined sockets are listed and sent room state.
 */
type Attachment = RoomUser & { connectionId: string; joined: boolean; space: string | null };

/**
 * One Durable Object per room (ADR 0010), named by the room's id. It is the only writer of
 * the room's row (ADR 0024); every RPC takes the id rather than reading its own name.
 */
export class Room extends DurableObject<Env> implements RoomRpc {
  private readonly record = new RoomRecord(this.env.DB);
  private readonly testObject = new TestObject(this.ctx.storage);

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
    server.serializeAttachment({
      ...user,
      connectionId: crypto.randomUUID(),
      joined: false,
      space: null,
    } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    // Frames queued behind one that closed the socket are still delivered; drop them.
    if (ws.readyState !== WebSocket.OPEN) return;
    const msg = typeof data === 'string' ? parseClientMessage(data) : null;
    const attachment = ws.deserializeAttachment() as Attachment;
    if (msg === null) {
      ws.close(1008, 'invalid message');
      return;
    }
    if (msg.type === 'hello') {
      await this.hello(ws, attachment);
      return;
    }
    if (!attachment.joined) {
      ws.close(1008, 'say hello first');
      return;
    }
    await this.handle(ws, attachment, msg);
  }

  private async hello(ws: WebSocket, attachment: Attachment): Promise<void> {
    // hello is said once; repeating it would make the room re-send the list to everyone.
    if (attachment.joined) {
      ws.close(1008, 'hello was already said');
      return;
    }
    ws.send(
      encodeServerMessage({
        type: 'welcome',
        protocol: PROTOCOL_VERSION,
        roomId: attachment.roomId,
        connectionId: attachment.connectionId,
      }),
    );
    ws.serializeAttachment({ ...attachment, joined: true } satisfies Attachment);
    this.broadcastParticipants();
    this.broadcast([ws], { type: 'item', ...(await this.testObject.state()) });
  }

  /** A message from a socket that has said hello. */
  private async handle(
    ws: WebSocket,
    attachment: Attachment,
    msg: Exclude<ClientMessage, { type: 'hello' }>,
  ): Promise<void> {
    switch (msg.type) {
      case 'space':
        ws.serializeAttachment({ ...attachment, space: msg.uuid } satisfies Attachment);
        this.broadcastParticipants();
        return;
      case 'head': {
        // Poses are relayed, never stored (ADR 0010).
        const others = this.joined().filter((other) => other !== ws);
        this.broadcast(others, {
          type: 'head',
          connectionId: attachment.connectionId,
          position: msg.position,
          quaternion: msg.quaternion,
        });
        return;
      }
      case 'grab': {
        const held = await this.testObject.grab(attachment.connectionId);
        // Refused: only the asker hears who holds it, so its client can let go.
        if (held === null) this.sendItem([ws], await this.testObject.state());
        else this.sendItem(this.joined(), held);
        return;
      }
      case 'move':
      case 'release': {
        const pose = { position: msg.position, quaternion: msg.quaternion };
        const next =
          msg.type === 'move'
            ? await this.testObject.move(attachment.connectionId, pose)
            : await this.testObject.release(attachment.connectionId, pose);
        if (next !== null) this.sendItem(this.joined(), next);
        return;
      }
    }
  }

  private sendItem(sockets: WebSocket[], state: ItemState): void {
    this.broadcast(sockets, { type: 'item', ...state });
  }

  /** A socket left: it lets go of what it held, and an empty room is tidied up. */
  private async left(ws: WebSocket): Promise<void> {
    this.broadcastParticipants(ws);
    const { connectionId } = ws.deserializeAttachment() as Attachment;
    const remaining = this.joined(ws);
    if (remaining.length === 0) {
      await this.testObject.clear();
      return;
    }
    const dropped = await this.testObject.dropHeldBy(connectionId);
    if (dropped !== null) this.sendItem(remaining, dropped);
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    await this.left(ws);
  }

  /** A socket that drops without a close frame (a headset sleeping) leaves the list too. */
  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.left(ws);
  }

  /** Open sockets that have said hello, except `leaving`. */
  private joined(leaving?: WebSocket): WebSocket[] {
    return this.ctx.getWebSockets().filter((ws) => {
      if (ws === leaving || ws.readyState !== WebSocket.OPEN) return false;
      return (ws.deserializeAttachment() as Attachment).joined;
    });
  }

  private broadcastParticipants(leaving?: WebSocket): void {
    const sockets = this.joined(leaving);
    const participants: Participant[] = sockets.map((ws) => {
      const { connectionId, userId, name, space } = ws.deserializeAttachment() as Attachment;
      return { connectionId, userId, name, space };
    });
    this.broadcast(sockets, { type: 'participants', participants });
  }

  private broadcast(sockets: WebSocket[], msg: ServerMessage): void {
    const data = encodeServerMessage(msg);
    for (const ws of sockets) ws.send(data);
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
