import type { Pose, Quat } from '@moxia/protocol';
import { Quaternion, Vector3 } from 'three';
import { describe, expect, test } from 'vite-plus/test';
import { facing, windowPlacement } from './window-placement';

const yaw = (radians: number): Quat => [0, Math.sin(radians / 2), 0, Math.cos(radians / 2)];
const pitch = (radians: number): Quat => [Math.sin(radians / 2), 0, 0, Math.cos(radians / 2)];
const times = (a: Quat, b: Quat): Quat =>
  new Quaternion(...a).multiply(new Quaternion(...b)).toArray() as Quat;

/** The direction a pose's front (+Z, the plane's visible side) points to. */
const front = (pose: Pose) =>
  new Vector3(0, 0, 1).applyQuaternion(new Quaternion(...pose.quaternion));

const close = (actual: readonly number[], expected: readonly number[]) =>
  actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i]!, 5));

describe('windowPlacement', () => {
  test('0.55 m ahead on the horizontal, its top edge 0.1 m below the eyes, facing the head', () => {
    const placed = windowPlacement({ position: [1, 1.6, 2], quaternion: [0, 0, 0, 1] }, 0.3);
    close(placed.position, [1, 1.35, 1.45]);
    close(front(placed).toArray(), [0, 0, 1]);
  });

  test('follows the head’s yaw', () => {
    // Turned 90° left: forward is -X.
    const placed = windowPlacement({ position: [0, 1.5, 0], quaternion: yaw(Math.PI / 2) }, 0.3);
    close(placed.position, [-0.55, 1.25, 0]);
    close(front(placed).toArray(), [1, 0, 0]);
  });

  test('ignores pitch and roll: the panel stays upright and level with the gaze’s heading', () => {
    const placed = windowPlacement(
      {
        position: [0, 1.5, 0],
        quaternion: times(yaw(Math.PI), pitch(-0.6)),
      },
      0.3,
    );
    close(placed.position, [0, 1.25, 0.55]);
    close(front(placed).toArray(), [0, 0, -1]);
    close(
      new Vector3(0, 1, 0).applyQuaternion(new Quaternion(...placed.quaternion)).toArray(),
      [0, 1, 0],
    );
  });

  test('a head looking straight down still places the panel where it faces', () => {
    const placed = windowPlacement({ position: [0, 1.5, 0], quaternion: pitch(-Math.PI / 2) }, 0.3);
    close(placed.position, [0, 1.25, -0.55]);
    close(front(placed).toArray(), [0, 0, 1]);
  });
});

describe('facing', () => {
  test('turns about the vertical only, so +Z points at the target', () => {
    close(facing([0, 1, 0], [0, 5, -2]), yaw(Math.PI));
    close(facing([0, 1, 0], [3, 0, 0]), yaw(Math.PI / 2));
  });

  test('keeps no turn when the target is straight above or below', () => {
    close(facing([0, 1, 0], [0, 2, 0]), [0, 0, 0, 1]);
  });
});
