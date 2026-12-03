import type { Pose } from '@moxia/protocol';

/**
 * Whether every number in `pose` is finite. A tracking loss can give NaN, which JSON sends
 * as null; the room refuses it by closing the connection, so such poses are never sent.
 */
export function isFinitePose(pose: Pose): boolean {
  return [...pose.position, ...pose.quaternion].every(Number.isFinite);
}
