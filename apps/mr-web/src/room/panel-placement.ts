import type { Pose, Vec3 } from '@moxia/protocol';

/** How far outside the farthest head a panel goes, in metres (spec 0011 Behavior 7). */
export const GAP_OUTSIDE = 0.6;
/** How far above the group's mean eye height. */
const ABOVE_EYES = 0.05;
/** Alone, how far in front of the sharer. */
const ALONE_AHEAD = 1;
/** The space left between panels side by side. */
const BETWEEN = 0.1;
/** With no head to go by (the room's 2D page): the cube's start, facing the origin. */
export const START: Pose = { position: [0, 1, -1], quaternion: [0, 0, 0, 1] };

export interface PlacementInput {
  /** Every fresh head in the room, the sharer's included. */
  heads: Vec3[];
  /** The sharer's head, or null on the 2D page. */
  sharer: Pose | null;
  /** The panels already in the space. */
  panels: { position: Vec3; width: number }[];
  /** The new panel's width in metres. */
  width: number;
}

/** A yaw-only rotation whose front (+z) points along (dx, dz). */
function facingAlong(dx: number, dz: number): Pose['quaternion'] {
  const yaw = Math.atan2(dx, dz);
  return [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];
}

/** The floor-plane yaw of a head's pose (its forward is -z). */
function yawOf({ quaternion: [x, y, z, w] }: Pose): number {
  // Yaw of the rotated -z axis, ignoring pitch and roll.
  const fx = -(2 * (x * z + w * y));
  const fz = -(1 - 2 * (x * x + y * y));
  return Math.atan2(-fx, -fz);
}

/**
 * Where a newly shared panel goes (spec 0011 Behavior 7): at the edge of the group like a
 * whiteboard, never between people. With two or more heads, it goes along the bisector of
 * the widest angular gap around the heads' centre on the floor (on a tie, the one on the
 * sharer's right), `GAP_OUTSIDE` beyond the farthest head, a little above mean eye height,
 * facing the centre. Alone, it goes 1 m ahead of the sharer. Then it steps sideways until it
 * overlaps no panel already there.
 */
export function placePanel({ heads, sharer, panels, width }: PlacementInput): Pose {
  let pose: Pose;
  if (sharer === null) {
    pose = START;
  } else if (heads.length < 2) {
    const yaw = yawOf(sharer);
    const [sx, sy, sz] = sharer.position;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    pose = {
      position: [sx + fx * ALONE_AHEAD, sy, sz + fz * ALONE_AHEAD],
      quaternion: facingAlong(-fx, -fz),
    };
  } else {
    pose = besideGroup(heads, sharer);
  }
  return stepAside(pose, panels, width);
}

function besideGroup(heads: Vec3[], sharer: Pose): Pose {
  const n = heads.length;
  const cx = heads.reduce((s, h) => s + h[0], 0) / n;
  const cz = heads.reduce((s, h) => s + h[2], 0) / n;
  const eyes = heads.reduce((s, h) => s + h[1], 0) / n;
  const radius = Math.max(...heads.map((h) => Math.hypot(h[0] - cx, h[2] - cz)));
  const angles = heads.map((h) => Math.atan2(h[2] - cz, h[0] - cx)).sort((a, b) => a - b);

  const yaw = yawOf(sharer);
  const right: [number, number] = [Math.cos(yaw), -Math.sin(yaw)];
  let best = { size: -1, bisector: 0, rightness: -Infinity };
  for (let i = 0; i < n; i++) {
    const from = angles[i] as number;
    const to = i + 1 < n ? (angles[i + 1] as number) : (angles[0] as number) + 2 * Math.PI;
    const size = to - from;
    const bisector = from + size / 2;
    const rightness = Math.cos(bisector) * right[0] + Math.sin(bisector) * right[1];
    const wider = size > best.size + 1e-6;
    const tie = Math.abs(size - best.size) <= 1e-6;
    if (wider || (tie && rightness > best.rightness)) best = { size, bisector, rightness };
  }

  const dx = Math.cos(best.bisector);
  const dz = Math.sin(best.bisector);
  const out = radius + GAP_OUTSIDE;
  return {
    position: [cx + dx * out, eyes + ABOVE_EYES, cz + dz * out],
    quaternion: facingAlong(-dx, -dz),
  };
}

/** Steps `pose` along its own right until no panel is closer than both widths allow. */
function stepAside(pose: Pose, panels: PlacementInput['panels'], width: number): Pose {
  const [, y, , w] = pose.quaternion;
  const yaw = 2 * Math.atan2(y, w);
  const side: [number, number] = [Math.cos(yaw), -Math.sin(yaw)];
  const [x0, y0, z0] = pose.position;
  for (let k = 0; ; k++) {
    const x = x0 + side[0] * k * (width + BETWEEN);
    const z = z0 + side[1] * k * (width + BETWEEN);
    const clear = panels.every(
      (p) =>
        Math.hypot(p.position[0] - x, p.position[2] - z) >= (p.width + width) / 2 + BETWEEN / 2,
    );
    if (clear) return { position: [x, y0, z], quaternion: pose.quaternion };
  }
}
