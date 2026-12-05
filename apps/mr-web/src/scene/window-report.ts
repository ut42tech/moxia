import type { WindowStatus } from '../room/room-status';

/**
 * Where the user's window is and which page it shows, and where the palm's button is while it
 * shows, for the page's status text (the end-to-end tests read it).
 * The window's system sets it every frame; listeners hear only of changes at the status's
 * precision (centimetres).
 */
export class WindowReport {
  value: WindowStatus | null = null;
  /** The palm's button's centre while it shows (spec 0010), else null. */
  palm: readonly number[] | null = null;
  private key = 'hidden';
  private palmKey = 'hidden';
  private readonly listeners = new Set<() => void>();

  set(value: WindowStatus | null): void {
    const key =
      value === null
        ? 'hidden'
        : [...value.position, value.widthM, value.heightM].map((n) => n.toFixed(2)).join(' ') +
          ` ${value.page}`;
    if (key === this.key) return;
    this.key = key;
    this.value = value;
    for (const listener of this.listeners) listener();
  }

  setPalm(position: readonly number[] | null): void {
    const key = position === null ? 'hidden' : position.map((n) => n.toFixed(2)).join(' ');
    if (key === this.palmKey) return;
    this.palmKey = key;
    this.palm = position;
    for (const listener of this.listeners) listener();
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
