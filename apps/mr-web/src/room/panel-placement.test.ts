import { describe, expect, test } from 'vite-plus/test';
import type { Pose, Vec3 } from '@moxia/protocol';
import { GAP_OUTSIDE, placePanel, START } from './panel-placement';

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

describe('placePanel (spec 0011 Behavior 7)', () => {
  test('two people: beside them on the sharer’s right, at eye level a little above, facing the centre', () => {
    const a: Vec3 = [-0.5, 1.6, 0];
    const b: Vec3 = [0.5, 1.6, 0];
    const pose = placePanel({ heads: [a, b], sharer: facing(a, [0.5, 0]), panels: [], width: W });
    expect(pose.position[0]).toBeCloseTo(0);
    expect(pose.position[1]).toBeCloseTo(1.65);
    expect(pose.position[2]).toBeCloseTo(0.5 + GAP_OUTSIDE);
    const [fx, fz] = front(pose);
    expect(fx).toBeCloseTo(0);
    expect(fz).toBeCloseTo(-1);
  });

  test('the same two people with the other as sharer: the other side', () => {
    const a: Vec3 = [-0.5, 1.6, 0];
    const b: Vec3 = [0.5, 1.6, 0];
    const pose = placePanel({ heads: [a, b], sharer: facing(b, [-0.5, 0]), panels: [], width: W });
    expect(pose.position[2]).toBeCloseTo(-(0.5 + GAP_OUTSIDE));
  });

  test('three people: in the widest gap, just outside the group', () => {
    const at = (deg: number): Vec3 => [
      Math.cos((deg * Math.PI) / 180),
      1.6,
      Math.sin((deg * Math.PI) / 180),
    ];
    // The widest gap is from 300° round to 90°.
    const heads = [at(90), at(210), at(300)];
    const pose = placePanel({
      heads,
      sharer: facing(heads[0] as Vec3, [0, 0]),
      panels: [],
      width: W,
    });
    const cx = heads.reduce((s, h) => s + h[0], 0) / 3;
    const cz = heads.reduce((s, h) => s + h[2], 0) / 3;
    const angle = (p: Vec3) => (Math.atan2(p[2] - cz, p[0] - cx) * 180) / Math.PI;
    const from = angle(heads[2] as Vec3); // about -60
    const to = angle(heads[0] as Vec3); // about 97
    expect(angle(pose.position)).toBeGreaterThan(from);
    expect(angle(pose.position)).toBeLessThan(to);
    const radius = Math.max(...heads.map((h) => Math.hypot(h[0] - cx, h[2] - cz)));
    expect(Math.hypot(pose.position[0] - cx, pose.position[2] - cz)).toBeCloseTo(
      radius + GAP_OUTSIDE,
    );
  });

  test('alone: 1 m in front of the sharer at eye height, facing them', () => {
    const me: Vec3 = [2, 1.5, 3];
    const pose = placePanel({ heads: [me], sharer: facing(me, [2, 2]), panels: [], width: W });
    expect(pose.position[0]).toBeCloseTo(2);
    expect(pose.position[1]).toBeCloseTo(1.5);
    expect(pose.position[2]).toBeCloseTo(2);
    const [fx, fz] = front(pose);
    expect(fx).toBeCloseTo(0);
    expect(fz).toBeCloseTo(1);
  });

  test('no sharer pose (the 2D page): the cube’s start', () => {
    expect(placePanel({ heads: [], sharer: null, panels: [], width: W })).toEqual(START);
  });

  test('a later panel steps sideways and overlaps none', () => {
    const first = placePanel({ heads: [], sharer: null, panels: [], width: W });
    const second = placePanel({
      heads: [],
      sharer: null,
      panels: [{ position: first.position, width: W }],
      width: W,
    });
    const third = placePanel({
      heads: [],
      sharer: null,
      panels: [
        { position: first.position, width: W },
        { position: second.position, width: W },
      ],
      width: W,
    });
    const gap = (p: Pose, q: Pose) =>
      Math.hypot(p.position[0] - q.position[0], p.position[2] - q.position[2]);
    expect(gap(first, second)).toBeGreaterThanOrEqual(W);
    expect(gap(first, third)).toBeGreaterThanOrEqual(W);
    expect(gap(second, third)).toBeGreaterThanOrEqual(W);
  });
});
