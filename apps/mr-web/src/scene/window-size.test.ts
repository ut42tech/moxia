import { describe, expect, test } from 'vite-plus/test';
import { WINDOW_LIMITS, WindowSize } from './window-size';

const close = (n: number) => Math.round(n * 1000) / 1000;

describe('WindowSize', () => {
  test('starts at 0.40 × 0.36 m, 480 px wide', () => {
    const size = new WindowSize();
    expect([size.widthM, size.heightM]).toEqual([0.4, 0.36]);
    expect(size.cssWidth).toBe(480);
  });

  test('pulling right and down grows', () => {
    const size = new WindowSize();
    size.resizeBy(0.1, -0.05);
    expect([close(size.widthM), close(size.heightM)]).toEqual([0.5, 0.41]);
    expect(size.cssWidth).toBe(600);
  });

  test('clamps at the limits', () => {
    const size = new WindowSize();
    size.resizeBy(1, -1);
    expect([size.widthM, size.heightM]).toEqual([
      WINDOW_LIMITS.maxWidthM,
      WINDOW_LIMITS.maxHeightM,
    ]);
    size.resizeBy(-1, 1);
    expect([size.widthM, size.heightM]).toEqual([
      WINDOW_LIMITS.minWidthM,
      WINDOW_LIMITS.minHeightM,
    ]);
  });

  test('a drag back from past the limit moves at once', () => {
    const size = new WindowSize();
    size.resizeBy(1, 0);
    size.resizeBy(-0.1, 0);
    expect(close(size.widthM)).toBe(0.7);
  });
});
