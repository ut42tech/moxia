/**
 * Whether the other people's head markers show (spec 0001 behavior 4). In a shared space
 * the people are in the room, so by default only their names float above them; the marker
 * (a head with a nose) is for checking the alignment, switched on from the Status page.
 * This device only; it is not sent.
 */
export class HeadMarkers {
  private on = false;
  private readonly listeners = new Set<() => void>();

  get shown(): boolean {
    return this.on;
  }

  toggle(): void {
    this.on = !this.on;
    for (const listener of this.listeners) listener();
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
