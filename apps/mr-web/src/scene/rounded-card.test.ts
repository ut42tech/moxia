import { afterEach, expect, test } from 'vite-plus/test';
import { CARD_RADIUS_PX, clearRoundedCards, roundedCardGeometry } from './rounded-card';

afterEach(clearRoundedCards);

function bounds(g: ReturnType<typeof roundedCardGeometry>) {
  g.computeBoundingBox();
  return g.boundingBox!;
}

test('fills the unit square and is cached by size', () => {
  const a = roundedCardGeometry(800, 600);
  expect(roundedCardGeometry(800, 600)).toBe(a);
  expect(roundedCardGeometry(801, 600)).not.toBe(a);
  const box = bounds(a);
  expect(box.min.x).toBeCloseTo(-0.5);
  expect(box.max.y).toBeCloseTo(0.5);
});

test('the corner is cut by the radius in pixels, whatever the size', () => {
  for (const [w, h] of [
    [800, 600],
    [200, 1000],
  ] as const) {
    const g = roundedCardGeometry(w, h);
    const pos = g.getAttribute('position');
    let cornerGap = Infinity;
    for (let i = 0; i < pos.count; i++) {
      // No vertex sits in the square corner: its distance to the corner is at least the
      // chord of the arc, so measured in pixels it is more than ~0.29 * radius.
      const dx = (0.5 - Math.abs(pos.getX(i))) * w;
      const dy = (0.5 - Math.abs(pos.getY(i))) * h;
      cornerGap = Math.min(cornerGap, Math.hypot(dx, dy));
    }
    expect(cornerGap).toBeGreaterThan(CARD_RADIUS_PX * 0.2);
  }
});

test('a radius larger than the card is clamped to half its side', () => {
  const g = roundedCardGeometry(20, 20, 24);
  expect(bounds(g).max.x).toBeCloseTo(0.5);
});
