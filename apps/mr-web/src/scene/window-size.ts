/** CSS pixels per metre for HTML drawn in a window (480 px across 0.4 m, as before). */
export const PX_PER_M = 1200;

/** The summary window's limits in metres (design 2026-12-05). */
export const WINDOW_LIMITS = { minWidthM: 0.3, maxWidthM: 0.8, minHeightM: 0.3, maxHeightM: 0.6 };

/** The size a window first shows at. */
export const WINDOW_START = { widthM: 0.4, heightM: 0.36 };

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/**
 * A window's size in metres, changed by dragging its bottom-right corner. The top-left
 * corner stays put, so the corner stays under the hand. Only the width reaches the HTML
 * (`cssWidth`); the height only sets how much of it shows.
 */
export class WindowSize {
  widthM: number;
  heightM: number;

  constructor(start = WINDOW_START) {
    this.widthM = start.widthM;
    this.heightM = start.heightM;
  }

  /** The corner moved by `dxM` right and `dyM` up in the window's plane. */
  resizeBy(dxM: number, dyM: number): void {
    this.widthM = clamp(this.widthM + dxM, WINDOW_LIMITS.minWidthM, WINDOW_LIMITS.maxWidthM);
    this.heightM = clamp(this.heightM - dyM, WINDOW_LIMITS.minHeightM, WINDOW_LIMITS.maxHeightM);
  }

  get cssWidth(): number {
    return Math.round(this.widthM * PX_PER_M);
  }
}
