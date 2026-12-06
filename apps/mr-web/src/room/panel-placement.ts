import type { Pose, Vec3 } from '@moxia/protocol';

/** How far in front of the sharer a new panel goes, in metres (spec 0011 Behavior 8). */
export const AHEAD = 0.7;
/** The space left between panels side by side. */
const BETWEEN = 0.1;
/** With no head to go by (the room's 2D page): the cube's start, facing the origin. */
export const START: Pose = { position: [0, 1, -1], quaternion: [0, 0, 0, 1] };

export interface PlacementInput {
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
 * Where a newly shared panel goes (spec 0011 Behavior 8): near the one who shares it, `AHEAD`
 * in front of them at eye height and facing them, however many people are in the room; they
 * move it from there. Then it steps to their right until it overlaps no panel already there.
 */
export function placePanel({ sharer, panels, width }: PlacementInput): Pose {
  if (sharer === null) return stepAside(START, panels, width);
  const yaw = yawOf(sharer);
  const [sx, sy, sz] = sharer.position;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const pose: Pose = {
    position: [sx + fx * AHEAD, sy, sz + fz * AHEAD],
    quaternion: facingAlong(-fx, -fz),
  };
  return stepAside(pose, panels, width);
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
