import { describe, expect, test } from 'vite-plus/test';
import { PX_PER_M, WINDOW_LIMITS, WindowSize } from './window-size';

const close = (n: number) => Math.round(n * 1000) / 1000;

describe('WindowSize', () => {
  test('starts at 0.40 × 0.36 m, 480 px wide', () => {
    const size = new WindowSize();
    expect([size.widthM, size.heightM]).toEqual([0.4, 0.36]);
    expect(size.cssWidth).toBe(480);
  });

  test('pulling right and down grows', () => {
    const size = new WindowSize();
    size.begin();
    size.resizeTo(0.1, -0.05);
    expect([close(size.widthM), close(size.heightM)]).toEqual([0.5, 0.41]);
    expect(size.cssWidth).toBe(600);
  });

  test('clamps at the limits', () => {
    const size = new WindowSize();
    size.begin();
    size.resizeTo(1, -1);
    expect([size.widthM, size.heightM]).toEqual([
      WINDOW_LIMITS.maxWidthM,
      WINDOW_LIMITS.maxHeightM,
    ]);
    size.resizeTo(-1, 1);
    expect([size.widthM, size.heightM]).toEqual([
      WINDOW_LIMITS.minWidthM,
      WINDOW_LIMITS.minHeightM,
    ]);
  });

  test('a drag past the limit and back keeps the corner under the hand', () => {
    const size = new WindowSize();
    size.begin();
    size.resizeTo(0.5, 0); // the hand is 0.1 m past the 0.8 m limit
    expect(size.widthM).toBe(0.8);
    size.resizeTo(0.45, 0); // still 0.05 m past it
    expect(size.widthM).toBe(0.8);
    size.resizeTo(0.35, 0); // back inside: the corner is where the hand is
    expect(close(size.widthM)).toBe(0.75);
  });

  test('each drag starts from the size it found', () => {
    const size = new WindowSize();
    size.begin();
    size.resizeTo(0.1, 0);
    size.begin();
    size.resizeTo(0.1, -0.04);
    expect([close(size.widthM), close(size.heightM)]).toEqual([0.6, 0.4]);
  });

  test('at its smallest, the resize handle is at least 20 cm below ▼', () => {
    // summary.uikitml: ▼ ends 126 px from the top; the handle's grab area reaches 56 px up
    // from the bottom. IWSDK's touch hover holds until 20 cm, and touch wins over grab.
    const gapPx = WINDOW_LIMITS.minHeightM * PX_PER_M - 56 - 126;
    expect(gapPx).toBeGreaterThanOrEqual(0.2 * PX_PER_M);
  });
});
