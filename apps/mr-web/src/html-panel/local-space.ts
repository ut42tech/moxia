import { Matrix4, type WebXRManager } from 'three';

/**
 * The session's un-offset `local` reference space, seen from the scene's world space.
 *
 * The browser's XR input routing reads a panel root's CSS transform as metres in `local`
 * (ADR 0027), while the scene's world space is whatever reference space the session uses
 * (`xr.getReferenceSpace()`). Each frame, `update` gives the matrix from world coordinates
 * to `local` coordinates.
 */
export class LocalSpace {
  private session: XRSession | null = null;
  private local: XRReferenceSpace | null = null;
  private readonly localFromWorld = new Matrix4();
  private readonly onStart = () => this.start();
  private readonly onEnd = () => this.end();

  constructor(private readonly xr: WebXRManager) {
    xr.addEventListener('sessionstart', this.onStart);
    xr.addEventListener('sessionend', this.onEnd);
    if (xr.getSession() !== null) this.start();
  }

  /**
   * `local ← world` for this frame, or `null` outside a session, before `local` resolved, or
   * when the browser cannot relate the spaces. The returned matrix is reused by the next call.
   */
  update(frame: XRFrame | undefined): Matrix4 | null {
    const world = this.xr.getReferenceSpace();
    if (frame === undefined || this.local === null || world === null) return null;
    // The pose of the world space in `local`'s coordinates maps world points to local ones.
    const pose = frame.getPose(world, this.local);
    if (pose == null) return null;
    return this.localFromWorld.fromArray(pose.transform.matrix);
  }

  dispose(): void {
    this.xr.removeEventListener('sessionstart', this.onStart);
    this.xr.removeEventListener('sessionend', this.onEnd);
    this.end();
  }

  private start(): void {
    const session = this.xr.getSession();
    this.session = session;
    this.local = null;
    if (session === null) return;
    session.requestReferenceSpace('local').then(
      (space) => {
        // The session may have ended (or another begun) while the space was resolving.
        if (this.session === session) this.local = space;
      },
      (error: unknown) => console.error('html panel: no local reference space', error),
    );
  }

  private end(): void {
    this.session = null;
    this.local = null;
  }
}
