import type { HeadMessage, ItemMessage, ItemState, Participant, Pose } from '@moxia/protocol';
import type { RoomConnection } from './room-connection';
import { SharedSpace, type Alignment, type SpaceSource } from './shared-space';

const STALE_MS = 2500;

/** The parts of `RoomConnection` the link uses; tests pass a stand-in. */
export type LinkConnection = Pick<
  RoomConnection,
  'connectionId' | 'send' | 'onParticipants' | 'onHead' | 'onItem'
>;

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
  /** The welcome line once joined, or why joining failed; null while waiting. */
  hello: string | Error | null = null;
  private space: SharedSpace | null = null;
  /** A session started and its shared space is still being asked for. */
  private starting = false;
  /** How the request for the shared space went, for the hand panel (ADR 0003). */
  note: string | null = null;
  private stopSpace: (() => void) | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(
    readonly connection: LinkConnection,
    private readonly now: () => number = () => performance.now(),
  ) {
    connection.onParticipants((list) => this.participantsChanged(list));
    connection.onHead((msg) => this.headChanged(msg));
    connection.onItem((msg) => this.itemChanged(msg));
  }

  get alignment(): Alignment | null {
    return this.space?.alignment ?? (this.starting ? 'pending' : null);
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

  /** An XR session started; its shared space is asked for on the first frame. Pending until then. */
  beginSession(): void {
    this.endSession();
    this.starting = true;
    this.changed();
  }

  /** The session's reference space is `source` (null: no shared space); `note` says why. */
  startSession(source: SpaceSource | null, note: string | null = null): void {
    this.endSession();
    this.note = note;
    const space = new SharedSpace(source, (uuid) => this.connection.send({ type: 'space', uuid }));
    this.space = space;
    this.stopSpace = space.onChange(() => this.changed());
    this.evaluate();
    this.changed();
  }

  endSession(): void {
    const starting = this.starting;
    this.starting = false;
    this.note = null;
    if (this.space === null) {
      if (starting) this.changed();
      return;
    }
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
    for (const id of this.heads.keys()) {
      if (!present.has(id)) {
        this.heads.delete(id);
        this.headSeenAt.delete(id);
      }
    }
    this.evaluate();
    this.changed();
  }

  private headChanged({ connectionId, position, quaternion }: HeadMessage): void {
    this.heads.set(connectionId, { position, quaternion });
    this.headSeenAt.set(connectionId, this.now());
    this.changed();
  }

  private itemChanged({ itemId, position, quaternion, heldBy }: ItemMessage): void {
    this.item = { itemId, position, quaternion, heldBy };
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
