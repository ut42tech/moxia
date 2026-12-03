import type { Participant } from '@moxia/protocol';

/**
 * `local`: no shared space (another browser, the flag off, the emulator): the client is not
 * co-located. `pending`: a shared space that may still be replaced. `aligned`: in the same
 * coordinates as the others (ADR 0003).
 */
export type Alignment = 'local' | 'pending' | 'aligned';

/** The reference space the session granted. Quest Browser's shared space carries `UUId`. */
export type SpaceSource = EventTarget & { UUId?: unknown; uuid?: unknown };

/** Runs `tick` every `ms` milliseconds; returns a cancel. Tests pass a stand-in. */
export type Every = (ms: number, tick: () => void) => () => void;

const everyInterval: Every = (ms, tick) => {
  const id = setInterval(tick, ms);
  return () => clearInterval(id);
};

/** How often the UUID is read again, as Quest Browser's sample does. */
const POLL_MS = 1000;

/** The shared space's UUID, or null for a space that has none (yet). */
export function readSpaceUuid(space: SpaceSource | null): string | null {
  if (space === null) return null;
  for (const value of [space.UUId, space.uuid]) {
    if (typeof value === 'string' && value !== '') return value;
  }
  return null;
}

/** Whether `space` is a shared space at all, even one whose UUID is still empty. */
function isShared(space: SpaceSource | null): space is SpaceSource {
  return space !== null && ('UUId' in space || 'uuid' in space);
}

/**
 * One XR session's shared space and whether it is aligned with the room (ADR 0003). It is
 * decided here, not guessed: a new UUID after a first one (a `reset`, or a change seen when
 * the UUID is read again each second), another participant reporting the same UUID, or
 * being the only participant with a shared space. A space whose UUID is still empty (the
 * browser's default space) waits. Aligned stays aligned for the session; later changes only
 * change coordinates. Every UUID change is reported, so the room can list it.
 */
export class SharedSpace {
  private state: Alignment;
  private current: string | null;
  private disposed = false;
  private last: { participants: Participant[]; self: string } | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly stopPolling: () => void;
  private readonly onReset = () => this.reread(true);

  constructor(
    private readonly space: SpaceSource | null,
    private readonly report: (uuid: string | null) => void,
    every: Every = everyInterval,
  ) {
    this.current = readSpaceUuid(space);
    const shared = isShared(space);
    this.state = shared ? 'pending' : 'local';
    if (shared) {
      space.addEventListener('reset', this.onReset);
      this.stopPolling = every(POLL_MS, () => this.refresh());
    } else {
      this.stopPolling = () => {};
    }
    report(this.current);
  }

  get alignment(): Alignment {
    return this.state;
  }

  get uuid(): string | null {
    return this.current;
  }

  /** Reads the UUID again; a change from one UUID to another counts as a reset. */
  refresh(): void {
    this.reread(false);
  }

  /** Applies rules 2 and 3 to the room's latest list; participants without a space do not count. */
  participantsChanged(participants: Participant[], selfConnectionId: string): void {
    this.last = { participants, self: selfConnectionId };
    this.evaluate();
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The session ended: stop listening and tell the room this client has no space. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopPolling();
    this.space?.removeEventListener('reset', this.onReset);
    this.report(null);
  }

  private reread(resetEvent: boolean): void {
    if (this.disposed || this.state === 'local') return;
    const previous = this.current;
    const next = readSpaceUuid(this.space);
    if (next === previous && !resetEvent) return;
    this.current = next;
    if (next !== previous) this.report(next);
    // A reset, or one UUID replaced by another: the browser moved this headset into the
    // others' space.
    const replaced = resetEvent || (previous !== null && next !== null);
    if (replaced && next !== null && this.state === 'pending') this.state = 'aligned';
    this.evaluate();
    this.changed();
  }

  private evaluate(): void {
    if (this.disposed || this.state !== 'pending' || this.current === null) return;
    if (this.last === null) return;
    const { participants, self } = this.last;
    const others = participants.filter((p) => p.connectionId !== self && p.space !== null);
    if (others.length === 0 || others.some((p) => p.space === this.current)) {
      this.state = 'aligned';
      this.changed();
    }
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }
}
