import type { SummaryWindowStatus } from '../room/room-status';

/**
 * Where the summary window is, for the page's status text (the end-to-end tests read it).
 * The window's system sets it every frame; listeners hear only of changes at the status's
 * precision (centimetres).
 */
export class SummaryWindowReport {
  value: SummaryWindowStatus | null = null;
  private key = 'hidden';
  private readonly listeners = new Set<() => void>();

  set(value: SummaryWindowStatus | null): void {
    const key =
      value === null
        ? 'hidden'
        : [...value.position, value.widthM, value.heightM].map((n) => n.toFixed(2)).join(' ');
    if (key === this.key) return;
    this.key = key;
    this.value = value;
    for (const listener of this.listeners) listener();
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
