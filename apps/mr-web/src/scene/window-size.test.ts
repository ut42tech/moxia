import { describe, expect, test } from 'vite-plus/test';
import { WINDOW_LIMITS, WINDOW_START, WindowSize } from './window-size';

const close = (n: number) => Math.round(n * 1000) / 1000;
/** A known size to measure drags from. */
const from = { widthM: 0.4, heightM: 0.36 };

describe('WindowSize', () => {
  test('starts at WINDOW_START, wide enough for the menu’s labels (spec 0010)', () => {
    const size = new WindowSize();
    expect([size.widthM, size.heightM]).toEqual([WINDOW_START.widthM, WINDOW_START.heightM]);
    expect(size.widthM).toBeGreaterThanOrEqual(0.5);
  });

  test('pulling right and down grows', () => {
    const size = new WindowSize(from);
    size.begin();
    size.resizeTo(0.1, -0.05);
    expect([close(size.widthM), close(size.heightM)]).toEqual([0.5, 0.41]);
    expect(size.cssWidth).toBe(600);
  });

  test('clamps at the limits', () => {
    const size = new WindowSize(from);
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
    const size = new WindowSize(from);
    size.begin();
    size.resizeTo(0.5, 0); // the hand is 0.1 m past the 0.8 m limit
    expect(size.widthM).toBe(0.8);
    size.resizeTo(0.45, 0); // still 0.05 m past it
    expect(size.widthM).toBe(0.8);
    size.resizeTo(0.35, 0); // back inside: the corner is where the hand is
    expect(close(size.widthM)).toBe(0.75);
  });

  test('each drag starts from the size it found', () => {
    const size = new WindowSize(from);
    size.begin();
    size.resizeTo(0.1, 0);
    size.begin();
    size.resizeTo(0.1, -0.04);
    expect([close(size.widthM), close(size.heightM)]).toEqual([0.6, 0.4]);
  });
});
