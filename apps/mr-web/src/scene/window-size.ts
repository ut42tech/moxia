/** CSS pixels per metre for HTML drawn in a window (480 px across 0.4 m, as before). */
export const PX_PER_M = 1200;

/**
 * The user window's limits in metres (spec 0010): never too small to read, never filling the
 * room. (Touch near the resize arc no longer matters: `GrabFirst` lets a pinch there grab.)
 */
export const WINDOW_LIMITS = { minWidthM: 0.3, maxWidthM: 0.8, minHeightM: 0.36, maxHeightM: 0.6 };

/** The size a window first shows at. */
export const WINDOW_START = { widthM: 0.56, heightM: 0.38 };

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/**
 * A window's size in metres, changed by dragging its bottom-right corner. The top-left
 * corner stays put, so the corner stays under the hand. Only the width reaches the HTML
 * (`cssWidth`); the height only sets how much of it shows.
 */
export class WindowSize {
  widthM: number;
  heightM: number;
  private from: { widthM: number; heightM: number };

  constructor(start = WINDOW_START) {
    this.widthM = start.widthM;
    this.heightM = start.heightM;
    this.from = { ...start };
  }

  /** A drag starts: later sizes are measured from this one. */
  begin(): void {
    this.from = { widthM: this.widthM, heightM: this.heightM };
  }

  /**
   * The corner has moved `dxM` right and `dyM` up in the window's plane since `begin`. The
   * size follows the total, clamped, so a hand that went past a limit and comes back finds
   * the corner where it is.
   */
  resizeTo(dxM: number, dyM: number): void {
    this.widthM = clamp(this.from.widthM + dxM, WINDOW_LIMITS.minWidthM, WINDOW_LIMITS.maxWidthM);
    this.heightM = clamp(
      this.from.heightM - dyM,
      WINDOW_LIMITS.minHeightM,
      WINDOW_LIMITS.maxHeightM,
    );
  }

  get cssWidth(): number {
    return Math.round(this.widthM * PX_PER_M);
  }
}
