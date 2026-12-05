import type { Pose, Quat, Vec3 } from '@moxia/protocol';
import { Quaternion, Vector3 } from 'three';

/** How far ahead of the eyes, on the horizontal, and how far below them (spec 0009). */
const AHEAD_M = 0.55;
const BELOW_M = 0.15;

/**
 * The turn about the vertical that points a panel's front (+Z) at `target`, from `from`.
 * No turn when the target is straight above or below.
 */
export function facing(from: Vec3, target: Vec3): Quat {
  const dx = target[0] - from[0];
  const dz = target[2] - from[2];
  if (Math.hypot(dx, dz) < 1e-6) return [0, 0, 0, 1];
  const half = Math.atan2(dx, dz) / 2;
  return [0, Math.sin(half), 0, Math.cos(half)];
}

/**
 * Where the summary panel appears for a head pose (spec 0009): 0.55 m ahead along the gaze's
 * heading, 0.15 m below eye height, upright and facing the head.
 */
export function summaryPlacement(head: Pose): Pose {
  const turn = new Quaternion(...head.quaternion);
  const ahead = new Vector3(0, 0, -1).applyQuaternion(turn);
  const lookingDown = ahead.y < 0;
  ahead.y = 0;
  if (ahead.lengthSq() < 1e-6) {
    // Looking straight down (or up): the top of the head points along (or against) the heading.
    ahead
      .set(0, 1, 0)
      .applyQuaternion(turn)
      .multiplyScalar(lookingDown ? 1 : -1);
    ahead.y = 0;
  }
  ahead.normalize();
  const [x, y, z] = head.position;
  const position: Vec3 = [x + ahead.x * AHEAD_M, y - BELOW_M, z + ahead.z * AHEAD_M];
  return { position, quaternion: facing(position, head.position) };
}
