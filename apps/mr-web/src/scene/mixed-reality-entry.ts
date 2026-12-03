/**
 * Entering mixed reality from the page (spec 0006), for where the browser shows no button
 * of its own (a home-screen shortcut has no address bar). `launch` starts the same session
 * as the browser's button; the scene reports when a session starts and ends.
 */
export class MixedRealityEntry {
  private inSession = false;
  private readonly listeners = new Set<() => void>();

  constructor(
    /** Whether this browser can open an immersive mixed-reality session. */
    readonly supported: boolean,
    private readonly launch: () => void,
  ) {}

  /** Whether a session is open, from the page's button or the browser's. */
  get active(): boolean {
    return this.inSession;
  }

  /** Starts a session; call from a user's press (the browser needs one). */
  enter(): void {
    if (this.supported && !this.inSession) this.launch();
  }

  setActive(active: boolean): void {
    if (active === this.inSession) return;
    this.inSession = active;
    for (const listener of this.listeners) listener();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
