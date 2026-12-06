import { DurableObject } from 'cloudflare:workers';
import type { Transcriber } from 'agents/voice/types';
import {
  encodeServerMessage,
  MAX_AUDIO_FRAME_BYTES,
  PANEL_WIDTH,
  parseClientMessage,
  PROTOCOL_VERSION,
  SUMMARY_IN_FLIGHT_MS,
  TEST_OBJECT_ID,
  type ImageOutput,
  type AgentOutput,
  type ClientMessage,
  type ItemState,
  type Participant,
  type Pose,
  type ServerMessage,
} from '@moxia/protocol';
import {
  readRoomUser,
  type AgentRpc,
  type NewRoom,
  type RoomRpc,
  type TranscriptLine,
  type RoomUser,
  type RoomWiring,
} from '@moxia/protocol/rpc';
import { RoomLog } from './room-log';
import { RoomRecord } from './room-record';
import { ShareLog } from './share-log';
import { SharedPanels } from './shared-panels';
import { speechTranscriber } from './speech-config';
import { SpeechStream } from './speech-stream';
import { TestObject } from './test-object';
import { Speakers } from './speakers';
import { agentStub } from './stubs';

/**
 * Who is on a socket: the user api sent from the room ticket (ADR 0012), this connection's
 * id, whether it has said hello, the shared-space UUID it reported (ADR 0003), and whether
 * its microphone is on (spec 0005). Only joined sockets are listed and sent room state.
 * Kept in the attachment, so it survives the room being evicted.
 */
type Attachment = RoomUser & {
  connectionId: string;
  joined: boolean;
  space: string | null;
  mic: boolean;
};

/**
 * One Durable Object per room (ADR 0010), named by the room's id. It is the only writer of
 * the room's row (ADR 0024); every RPC takes the id rather than reading its own name.
 */
export class Room extends DurableObject<Env> implements RoomRpc {
  private readonly record = new RoomRecord(this.env.DB);
  private readonly testObject = new TestObject(this.ctx.storage);
  private readonly log = new RoomLog(this.env.DB);
  private readonly panels = new SharedPanels(this.ctx.storage);
  private readonly shares = new ShareLog(this.env.DB);
  private readonly speakers = new Speakers(this.ctx.storage);
  /** A user's agent; tests replace it with a fake. */
  agents: (userId: string) => AgentRpc = (userId) => agentStub(this.env, userId);
  /**
   * Users whose summary is being made, with the request and when it started. Only in memory:
   * after an eviction a request is allowed again, which is harmless. An entry older than
   * `SUMMARY_IN_FLIGHT_MS` no longer blocks, in case the agent died without delivering.
   */
  private readonly summarizing = new Map<string, { requestId: string; since: number }>();
  /** The clock for `summarizing`; tests replace it to move time. */
  now: () => number = Date.now;
  /** Speech to text; tests replace it with a fake. */
  transcriber: Transcriber = speechTranscriber(this.env.DEEPGRAM_API_KEY);
  /**
   * Each connection's speech stream, by connection id. Only in memory: after an eviction the
   * next frame from a connection whose microphone is on opens a new one.
   */
  private readonly streams = new Map<string, SpeechStream>();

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
      mic: false,
    } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    // Frames queued behind one that closed the socket are still delivered; drop them.
    if (ws.readyState !== WebSocket.OPEN) return;
    const attachment = ws.deserializeAttachment() as Attachment;
    if (typeof data !== 'string') {
      this.audio(ws, attachment, data);
      return;
    }
    const msg = parseClientMessage(data);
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
    await this.speakers.remember(attachment.userId, attachment.name);
    this.broadcastParticipants();
    this.broadcast([ws], { type: 'item', ...(await this.testObject.state()) });
    for (const panel of await this.panels.all()) this.sendItem([ws], panel);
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
      case 'mic':
        ws.serializeAttachment({ ...attachment, mic: msg.on } satisfies Attachment);
        if (!msg.on) await this.stopSpeech(attachment.connectionId);
        return;
      case 'speech-end':
        this.streams.get(attachment.connectionId)?.speechEnd();
        return;
      case 'summary-request':
        this.summarize(ws, attachment, msg.requestId);
        return;
      case 'image-request':
        this.draw(ws, attachment, msg.requestId);
        return;
      case 'image-share':
        await this.share(attachment, msg.imageId, {
          position: msg.position,
          quaternion: msg.quaternion,
        });
        return;
      case 'item-delete':
        await this.deletePanel(attachment, msg.itemId);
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
        const { connectionId } = attachment;
        if (msg.itemId === TEST_OBJECT_ID) {
          const held = await this.testObject.grab(connectionId);
          // Refused: only the asker hears who holds it, so its client can let go.
          if (held === null) this.sendItem([ws], await this.testObject.state());
          else this.sendItem(this.joined(), held);
          return;
        }
        const held = await this.panels.grab(msg.itemId, connectionId);
        if (held !== null) {
          this.sendItem(this.joined(), held);
          return;
        }
        // Refused: the asker hears who holds it, or that it is gone.
        const current = (await this.panels.all()).find((p) => p.itemId === msg.itemId);
        if (current !== undefined) this.sendItem([ws], current);
        else this.broadcast([ws], { type: 'item-removed', itemId: msg.itemId, by: '' });
        return;
      }
      case 'move':
      case 'release': {
        const pose = { position: msg.position, quaternion: msg.quaternion };
        const { connectionId } = attachment;
        let next;
        if (msg.itemId === TEST_OBJECT_ID) {
          next =
            msg.type === 'move'
              ? await this.testObject.move(connectionId, pose)
              : await this.testObject.release(connectionId, pose);
        } else {
          next =
            msg.type === 'move'
              ? await this.panels.move(msg.itemId, connectionId, pose, msg.width)
              : await this.panels.release(msg.itemId, connectionId, pose, msg.width);
        }
        if (next !== null) this.sendItem(this.joined(), next);
        return;
      }
    }
  }

  /**
   * Asks the user's agent for a summary. One at a time per user: a request while one is being
   * made is refused, and only the socket that asked is told, as an `error` for its request (the
   * user's other device may be the one waiting). The summary is not awaited; the agent hands
   * it back through `deliver`.
   */
  private summarize(ws: WebSocket, { roomId, userId }: Attachment, requestId: string): void {
    const now = this.now();
    const current = this.summarizing.get(userId);
    if (current !== undefined && now - current.since < SUMMARY_IN_FLIGHT_MS) {
      this.broadcast([ws], {
        type: 'agent-output',
        requestId,
        kind: 'summary',
        status: 'error',
        text: '',
      });
      return;
    }
    this.summarizing.set(userId, { requestId, since: now });
    Promise.resolve()
      .then(() => this.agents(userId).summarize({ roomId, userId, requestId }))
      .catch((error: unknown) => {
        console.error('the agent could not start a summary', error);
        return this.deliver(roomId, userId, {
          requestId,
          kind: 'summary',
          status: 'error',
          text: '',
        });
      })
      .catch((error: unknown) => {
        console.error('could not tell the user the summary failed', error);
      });
  }

  /**
   * Asks the user's agent to draw (spec 0011). The agent counts the user's drawings and
   * answers through `deliver`; if it cannot be reached, only the socket that asked is told.
   */
  private draw(ws: WebSocket, { roomId, userId }: Attachment, requestId: string): void {
    const failed: ImageOutput = {
      requestId,
      kind: 'image',
      status: 'error',
      imageId: null,
      reason: 'failed',
    };
    Promise.resolve()
      .then(() => this.agents(userId).drawImage({ roomId, userId, requestId }))
      .catch((error: unknown) => {
        console.error('the agent could not start a drawing', error);
        this.broadcast([ws], { type: 'agent-output', ...failed });
      });
  }

  /**
   * Shares one of the user's finished pictures into the room as a new panel at `pose`
   * (spec 0011, architecture rule 7: the share is the user's approval). The agent says
   * whether it is theirs; the room keeps a reference, never a copy (ADR 0028).
   */
  private async share({ roomId, userId, name }: Attachment, imageId: string, pose: Pose) {
    let shareable: { aspect: number } | null;
    try {
      shareable = await this.agents(userId).imageForShare(userId, imageId);
    } catch (error) {
      console.error('could not check a picture to share', error);
      return;
    }
    // The room may have emptied while the agent answered: its panels are gone with it.
    if (shareable === null || this.joined().length === 0) return;
    const itemId = crypto.randomUUID();
    // Logged first: the log row is what lets others fetch the picture (ADR 0028), so a
    // share that cannot be logged is not shown.
    try {
      await this.shares.shared({
        id: itemId,
        roomId,
        imageId,
        sharedBy: userId,
        sharedAt: Date.now(),
      });
    } catch (error) {
      console.error('could not log a share', error);
      return;
    }
    if (this.joined().length === 0) return;
    const panel = await this.panels.add({
      itemId,
      ...pose,
      heldBy: null,
      content: {
        kind: 'image',
        imageId,
        aspect: shareable.aspect,
        sharedBy: name,
        width: PANEL_WIDTH,
      },
    });
    this.sendItem(this.joined(), panel);
  }

  /** Anyone deletes a panel from the space (spec 0011); the cube is not a panel. */
  private async deletePanel({ userId, name }: Attachment, itemId: string): Promise<void> {
    if (itemId === TEST_OBJECT_ID || !(await this.panels.remove(itemId))) return;
    this.broadcast(this.joined(), { type: 'item-removed', itemId, by: name });
    await this.shares
      .deleted(itemId, userId, Date.now())
      .catch((error: unknown) => console.error('could not log a delete', error));
  }

  /** A binary frame: voiced audio from a joined connection whose microphone is on. */
  private audio(ws: WebSocket, attachment: Attachment, data: ArrayBuffer): void {
    if (!attachment.joined || !attachment.mic || data.byteLength > MAX_AUDIO_FRAME_BYTES) {
      ws.close(1008, 'unexpected audio');
      return;
    }
    this.speech(attachment).audio(data);
  }

  /** The connection's speech stream, opened on first use. */
  private speech({ connectionId, roomId, userId }: Attachment): SpeechStream {
    let stream = this.streams.get(connectionId);
    if (stream === undefined) {
      stream = new SpeechStream(this.transcriber, {
        caption: (caption) =>
          this.broadcast(this.joined(), { type: 'caption', connectionId, ...caption }),
        utterance: (utterance) => {
          this.log.add({ ...utterance, roomId, userId }).catch((error: unknown) => {
            console.error('could not write an utterance', error);
          });
        },
      });
      this.streams.set(connectionId, stream);
    }
    return stream;
  }

  /** Ends and closes a connection's speech stream; what was already said is still written. */
  private async stopSpeech(connectionId: string): Promise<void> {
    const stream = this.streams.get(connectionId);
    if (stream === undefined) return;
    this.streams.delete(connectionId);
    await stream.close();
  }

  private sendItem(sockets: WebSocket[], state: ItemState): void {
    this.broadcast(sockets, { type: 'item', ...state });
  }

  /** A socket left: it lets go of what it held, and an empty room is tidied up. */
  private async left(ws: WebSocket): Promise<void> {
    this.broadcastParticipants(ws);
    const { connectionId } = ws.deserializeAttachment() as Attachment;
    const remaining = this.joined(ws);
    // Not awaited before tidying up: ending the utterance waits for the model.
    const speech = this.stopSpeech(connectionId);
    if (remaining.length === 0) {
      await this.testObject.clear();
      await this.panels.clear();
    } else {
      const dropped = await this.testObject.dropHeldBy(connectionId);
      if (dropped !== null) this.sendItem(remaining, dropped);
      for (const panel of await this.panels.dropHeldBy(connectionId)) {
        this.sendItem(remaining, panel);
      }
    }
    await speech;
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

  async transcript(roomId: string, limit: number): Promise<TranscriptLine[]> {
    const rows = await this.log.latest(roomId, limit);
    return Promise.all(
      rows.map(async (row) => ({
        speaker: (await this.speakers.nameOf(row.userId)) ?? '参加者',
        startedAt: row.startedAt,
        text: row.text,
      })),
    );
  }

  async deliver(_roomId: string, userId: string, output: AgentOutput): Promise<void> {
    if (
      output.status !== 'streaming' &&
      this.summarizing.get(userId)?.requestId === output.requestId
    ) {
      this.summarizing.delete(userId);
    }
    const sockets = this.joined().filter(
      (ws) => (ws.deserializeAttachment() as Attachment).userId === userId,
    );
    this.broadcast(sockets, { type: 'agent-output', ...output });
  }
}
