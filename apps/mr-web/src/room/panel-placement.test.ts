import { describe, expect, test } from 'vite-plus/test';
import type { Pose, Vec3 } from '@moxia/protocol';
import { AHEAD, placePanel, START } from './panel-placement';

/** A pose at `position` facing the point `at` on the floor plane. */
function facing(position: Vec3, at: [number, number]): Pose {
  const yaw = Math.atan2(-(at[0] - position[0]), -(at[1] - position[2]));
  return { position, quaternion: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)] };
}

/** The floor-plane direction a pose's front (+z) points to. */
function front({ quaternion: [, y, , w] }: Pose): [number, number] {
  const yaw = 2 * Math.atan2(y, w);
  return [Math.sin(yaw), Math.cos(yaw)];
}

const W = 0.6;

describe('placePanel (spec 0011 Behavior 8)', () => {
  test('in front of the sharer, near, at eye height, facing them', () => {
    const me: Vec3 = [2, 1.5, 3];
    const pose = placePanel({ sharer: facing(me, [2, 2]), panels: [], width: W });
    expect(pose.position[0]).toBeCloseTo(2);
    expect(pose.position[1]).toBeCloseTo(1.5);
    expect(pose.position[2]).toBeCloseTo(3 - AHEAD);
    const [fx, fz] = front(pose);
    expect(fx).toBeCloseTo(0);
    expect(fz).toBeCloseTo(1);
  });

  test('a sharer turned sideways: in front of them all the same', () => {
    const me: Vec3 = [0, 1.6, 0];
    const pose = placePanel({ sharer: facing(me, [1, 0]), panels: [], width: W });
    expect(pose.position[0]).toBeCloseTo(AHEAD);
    expect(pose.position[2]).toBeCloseTo(0);
    const [fx, fz] = front(pose);
    expect(fx).toBeCloseTo(-1);
    expect(fz).toBeCloseTo(0);
  });

  test('no sharer pose (the 2D page): the cube’s start', () => {
    expect(placePanel({ sharer: null, panels: [], width: W })).toEqual(START);
  });

  test('a later panel goes to the sharer’s right and overlaps none', () => {
    const me: Vec3 = [0, 1.6, 0];
    const sharer = facing(me, [0, -1]);
    const first = placePanel({ sharer, panels: [], width: W });
    const second = placePanel({
      sharer,
      panels: [{ position: first.position, width: W }],
      width: W,
    });
    const third = placePanel({
      sharer,
      panels: [
        { position: first.position, width: W },
        { position: second.position, width: W },
      ],
      width: W,
    });
    expect(second.position[0]).toBeGreaterThan(first.position[0]);
    const gap = (p: Pose, q: Pose) =>
      Math.hypot(p.position[0] - q.position[0], p.position[2] - q.position[2]);
    expect(gap(first, second)).toBeGreaterThanOrEqual(W);
    expect(gap(first, third)).toBeGreaterThanOrEqual(W);
    expect(gap(second, third)).toBeGreaterThanOrEqual(W);
  });

  test('panels of other widths are kept clear by their own widths', () => {
    const sharer = facing([0, 1.6, 0], [0, -1]);
    const wide = { position: [0, 1.6, -AHEAD] as Vec3, width: 1.2 };
    const pose = placePanel({ sharer, panels: [wide], width: W });
    expect(pose.position[0]).toBeGreaterThanOrEqual((1.2 + W) / 2);
  });
});
