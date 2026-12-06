import {
  SUMMARY_CLIENT_WAIT_MS,
  TEST_OBJECT_ID,
  type AgentOutputMessage,
  type CaptionMessage,
  type HeadMessage,
  type ItemMessage,
  type ItemRemovedMessage,
  type ItemState,
  type Participant,
  type Pose,
} from '@moxia/protocol';
import { AgentOutputs } from './agent-outputs';
import { Captions, FINAL_CAPTION_MS } from './captions';
import { Gallery } from './gallery';
import { Panels } from './panels';
import type { RoomConnection } from './room-connection';
import { SharedSpace, type Alignment, type SpaceSource } from './shared-space';

const STALE_MS = 2500;

/** Runs `run` after `ms` milliseconds; the returned function cancels it. */
export type Schedule = (run: () => void, ms: number) => () => void;

const later: Schedule = (run, ms) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

/** The parts of `RoomConnection` the link uses; tests pass a stand-in. */
export type LinkConnection = Pick<
  RoomConnection,
  | 'connectionId'
  | 'send'
  | 'onParticipants'
  | 'onHead'
  | 'onItem'
  | 'onItemRemoved'
  | 'onCaption'
  | 'onAgentOutput'
>;

/** The room this link is for, as the gallery labels what is drawn in it (spec 0011). */
export type LinkRoom = { roomId: string; roomTitle: string | null };

/**
 * What the scene needs to know about its room, without rendering (spec 0001): who is in it,
 * the latest head of each other connection, the shared item, and the current XR session's
 * `SharedSpace`. Public content is shown only when `visible`: in a session, and not while
 * the shared space is pending (ADR 0003).
 */
export class RoomLink {
  participants: Participant[] | null = null;
  readonly heads = new Map<string, Pose>();
  private readonly headSeenAt = new Map<string, number>();
  item: ItemState | null = null;
  /** Everyone's current caption, the user's own included (spec 0005). */
  readonly captions: Captions;
  /** The agent's latest output for this user (spec 0009). */
  readonly outputs = new AgentOutputs();
  /** The pictures shared into the room (spec 0011). */
  readonly panels = new Panels();
  /** The user's gallery (spec 0011): pages from api and what the agent draws here. */
  readonly gallery: Gallery;
  /** The welcome line once joined, or why joining failed; null while waiting. */
  hello: string | Error | null = null;
  private space: SharedSpace | null = null;
  private stopSpace: (() => void) | null = null;
  /** Cancels the wait for the summary in flight. */
  private stopWaiting: () => void = () => {};
  private readonly listeners = new Set<() => void>();

  constructor(
    readonly connection: LinkConnection,
    private readonly now: () => number = () => performance.now(),
    private readonly schedule: Schedule = later,
    room: LinkRoom = { roomId: '', roomTitle: null },
  ) {
    this.captions = new Captions(now);
    this.gallery = new Gallery(room);
    connection.onItemRemoved((msg) => this.itemRemoved(msg));
    connection.onParticipants((list) => this.participantsChanged(list));
    connection.onCaption((msg) => this.captionChanged(msg));
    connection.onAgentOutput((msg) => this.agentOutputChanged(msg));
    connection.onHead((msg) => this.headChanged(msg));
    connection.onItem((msg) => this.itemChanged(msg));
  }

  get alignment(): Alignment | null {
    return this.space?.alignment ?? null;
  }

  get uuid(): string | null {
    return this.space?.uuid ?? null;
  }

  get visible(): boolean {
    return this.space !== null && this.space.alignment !== 'pending';
  }

  /**
   * Heads heard from in the last 2.5 s. Everyone in mixed reality sends at least once a
   * second, so an older one belongs to someone who left it (their marker is hidden).
   */
  freshHeads(): Map<string, Pose> {
    const now = this.now();
    return new Map(
      [...this.heads].filter(([id]) => now - (this.headSeenAt.get(id) ?? -Infinity) <= STALE_MS),
    );
  }

  /** A participant's name, or the connection id for one not listed. */
  nameOf(connectionId: string): string {
    return this.participants?.find((p) => p.connectionId === connectionId)?.name ?? connectionId;
  }

  /**
   * Joined (a welcome line) or failed. On joining, the current session's space is reported
   * again: a session that started before the socket opened had its report dropped.
   */
  setHello(hello: string | Error): void {
    this.hello = hello;
    if (typeof hello === 'string' && this.space !== null) {
      this.connection.send({ type: 'space', uuid: this.space.uuid });
    }
    this.changed();
  }

  /**
   * Asks the agent for a summary of the conversation. False, and nothing sent, while one is
   * in flight or before joining. With no final output within `SUMMARY_CLIENT_WAIT_MS` (a lost
   * message, an agent that died), the request ends here as failed, so it can be asked again.
   */
  requestSummary(): boolean {
    if (this.outputs.busy || typeof this.hello !== 'string') return false;
    const requestId = crypto.randomUUID();
    this.outputs.begin(requestId);
    this.stopWaiting();
    this.stopWaiting = this.schedule(() => {
      if (this.outputs.expire(requestId)) this.changed();
    }, SUMMARY_CLIENT_WAIT_MS);
    this.connection.send({ type: 'summary-request', requestId });
    this.changed();
    return true;
  }

  /** Asks the agent to draw (spec 0011). False, and nothing sent, before joining. */
  requestImage(): boolean {
    if (typeof this.hello !== 'string') return false;
    this.connection.send({ type: 'image-request', requestId: crypto.randomUUID() });
    return true;
  }

  /** Shares one of the user's pictures into the room at `pose` (spec 0011). */
  shareImage(imageId: string, pose: Pose): void {
    this.connection.send({ type: 'image-share', imageId, ...pose });
  }

  /** Deletes a panel from the space; the caller has asked the user to confirm. */
  deletePanel(itemId: string): void {
    this.connection.send({ type: 'item-delete', itemId });
  }

  /** An XR session started with `source` as its reference space. */
  startSession(source: SpaceSource | null): void {
    this.endSession();
    const space = new SharedSpace(source, (uuid) => this.connection.send({ type: 'space', uuid }));
    this.space = space;
    this.stopSpace = space.onChange(() => this.changed());
    this.evaluate();
    this.changed();
  }

  endSession(): void {
    if (this.space === null) return;
    this.stopSpace?.();
    this.space.dispose();
    this.space = null;
    this.stopSpace = null;
    this.changed();
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private participantsChanged(list: Participant[]): void {
    this.participants = list;
    const present = new Set(list.map((p) => p.connectionId));
    this.captions.keep(present);
    for (const id of this.heads.keys()) {
      if (!present.has(id)) {
        this.heads.delete(id);
        this.headSeenAt.delete(id);
      }
    }
    this.evaluate();
    this.changed();
  }

  private captionChanged(msg: CaptionMessage): void {
    this.captions.apply(msg);
    this.changed();
    // The page's status view redraws on changes only; tell it when a final caption is gone.
    if (msg.final) this.schedule(() => this.changed(), FINAL_CAPTION_MS);
  }

  private agentOutputChanged(msg: AgentOutputMessage): void {
    if (msg.kind === 'image') {
      const { type: _type, ...output } = msg;
      this.gallery.apply(output);
      this.changed();
      return;
    }
    this.outputs.apply(msg);
    if (!this.outputs.busy) this.stopWaiting();
    this.changed();
  }

  private headChanged({ connectionId, position, quaternion }: HeadMessage): void {
    this.heads.set(connectionId, { position, quaternion });
    this.headSeenAt.set(connectionId, this.now());
    this.changed();
  }

  private itemChanged(msg: ItemMessage): void {
    if (msg.itemId === TEST_OBJECT_ID) {
      const { itemId, position, quaternion, heldBy, content } = msg;
      this.item = { itemId, position, quaternion, heldBy, content };
    } else {
      this.panels.apply(msg);
    }
    this.changed();
  }

  private itemRemoved({ itemId }: ItemRemovedMessage): void {
    this.panels.remove(itemId);
    this.changed();
  }

  private evaluate(): void {
    const self = this.connection.connectionId;
    if (this.space !== null && this.participants !== null && self !== null) {
      this.space.participantsChanged(this.participants, self);
    }
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }
}
