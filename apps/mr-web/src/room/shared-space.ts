import type { Participant } from '@moxia/protocol';

/**
 * `local`: no shared space (another browser, the flag off, the emulator): the client is not
 * co-located. `pending`: a shared space that may still be replaced. `aligned`: in the same
 * coordinates as the others (ADR 0003).
 */
export type Alignment = 'local' | 'pending' | 'aligned';

/** The reference space the session granted. Quest Browser's shared space carries `UUId`. */
export type SpaceSource = EventTarget & { UUId?: unknown; uuid?: unknown };

/** The shared space's UUID, or null for a space that has none. */
export function readSpaceUuid(space: SpaceSource | null): string | null {
  if (space === null) return null;
  for (const value of [space.UUId, space.uuid]) {
    if (typeof value === 'string' && value !== '') return value;
  }
  return null;
}

/**
 * One XR session's shared space and whether it is aligned with the room (ADR 0003). It is
 * decided here, not guessed: a `reset` (a later headset was moved into the others' space),
 * another participant reporting the same UUID, or being the only participant with a shared
 * space. Aligned stays aligned for the session; a later `reset` only changes coordinates.
 * Every UUID change is reported, so the room can list it.
 */
export class SharedSpace {
  private state: Alignment;
  private current: string | null;
  private disposed = false;
  private readonly listeners = new Set<() => void>();
  private readonly onReset = () => {
    if (this.disposed) return;
    const next = readSpaceUuid(this.space);
    const uuidChanged = next !== this.current;
    this.current = next;
    if (uuidChanged) this.report(next);
    const wasAligned = this.state === 'aligned';
    this.state = 'aligned';
    if (uuidChanged || !wasAligned) this.changed();
  };

  constructor(
    private readonly space: SpaceSource | null,
    private readonly report: (uuid: string | null) => void,
  ) {
    this.current = readSpaceUuid(space);
    this.state = this.current === null ? 'local' : 'pending';
    if (this.current !== null) space?.addEventListener('reset', this.onReset);
    report(this.current);
  }

  get alignment(): Alignment {
    return this.state;
  }

  get uuid(): string | null {
    return this.current;
  }

  /** Applies rules 2 and 3 to the room's latest list; participants without a space do not count. */
  participantsChanged(participants: Participant[], selfConnectionId: string): void {
    if (this.disposed || this.state !== 'pending') return;
    const others = participants.filter(
      (p) => p.connectionId !== selfConnectionId && p.space !== null,
    );
    if (others.length === 0 || others.some((p) => p.space === this.current)) {
      this.state = 'aligned';
      this.changed();
    }
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The session ended: stop listening and tell the room this client has no space. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.space?.removeEventListener('reset', this.onReset);
    this.report(null);
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }
}
