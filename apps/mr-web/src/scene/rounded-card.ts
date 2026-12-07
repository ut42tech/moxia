import { Shape, ShapeGeometry } from '@iwsdk/core';

/** The front's `border-radius` in UIKit pixels (window.uikitml, panel.uikitml). */
export const CARD_RADIUS_PX = 24;

const SEGMENTS = 8;
const cache = new Map<string, ShapeGeometry>();

/**
 * A rounded rectangle in the unit square (-0.5..0.5), as the plane the panel's matrix scales
 * to the element's size. The matrix scales x and y separately, so the corner is an ellipse
 * of `radius / width` by `radius / height`: after scaling it is a circle of `radius` pixels.
 * The radius is clamped to half the side. One geometry per size, built once.
 */
export function roundedCardGeometry(
  width: number,
  height: number,
  radius = CARD_RADIUS_PX,
): ShapeGeometry {
  const key = `${width}x${height}/${radius}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const rx = Math.min(radius / width, 0.5);
  const ry = Math.min(radius / height, 0.5);
  const l = -0.5;
  const r = 0.5;
  const b = -0.5;
  const t = 0.5;
  const shape = new Shape();
  shape.moveTo(l + rx, b);
  shape.lineTo(r - rx, b);
  shape.absellipse(r - rx, b + ry, rx, ry, -Math.PI / 2, 0, false);
  shape.lineTo(r, t - ry);
  shape.absellipse(r - rx, t - ry, rx, ry, 0, Math.PI / 2, false);
  shape.lineTo(l + rx, t);
  shape.absellipse(l + rx, t - ry, rx, ry, Math.PI / 2, Math.PI, false);
  shape.lineTo(l, b + ry);
  shape.absellipse(l + rx, b + ry, rx, ry, Math.PI, Math.PI * 1.5, false);
  const geometry = new ShapeGeometry(shape, SEGMENTS);
  cache.set(key, geometry);
  return geometry;
}

/** Forgets the geometries (tests; and when a scene ends, to free them). */
export function clearRoundedCards(): void {
  for (const geometry of cache.values()) geometry.dispose();
  cache.clear();
}
