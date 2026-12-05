import { describe, expect, test } from 'vite-plus/test';
import { FOLLOW, LazyFollow, type HeadPose } from './lazy-follow';

type V = [number, number, number];
const head = (x: number, z: number, yaw = 0): HeadPose => ({ position: [x, 1.6, z], yaw });
/** 0.55 m ahead of a head at the origin looking along -Z, 0.15 m below the eyes. */
const ahead: V = [0, 1.45, -0.55];
const near = (a: V | null, b: V) => {
  expect(a).not.toBeNull();
  a!.forEach((n, i) => expect(n).toBeCloseTo(b[i]!, 2));
};

/** Runs `follow` frame by frame (every 20 ms) with the head at `pose`, from `from` ms. */
function run(follow: LazyFollow, pose: HeadPose, centre: V, from: number, ms: number) {
  let at = centre;
  for (let t = from; t <= from + ms; t += 20) at = follow.update(pose, at, t) ?? at;
  return at;
}

describe('LazyFollow', () => {
  test('stays while the head is within the distance and angle', () => {
    const follow = new LazyFollow();
    follow.anchor(head(0, 0), ahead, 0);
    expect(run(follow, head(0.2, 0, 0.3), ahead, 0, 3000)).toEqual(ahead);
  });

  test('after walking away and stopping, it eases back to the same place before the eyes', () => {
    const follow = new LazyFollow();
    follow.anchor(head(0, 0), ahead, 0);
    // Still walking: it waits.
    let t = 0;
    let at: V = ahead;
    for (let x = 0; x <= 1; x += 0.02, t += 20) at = follow.update(head(x, 0), at, t) ?? at;
    expect(at).toEqual(ahead);
    // Stopped: it moves only after settling, smoothly, and ends ahead of the new place.
    const settled = run(follow, head(1, 0), at, t, FOLLOW.settleMs - 40);
    expect(settled).toEqual(ahead);
    const halfway = run(follow, head(1, 0), settled, t + FOLLOW.settleMs, FOLLOW.durationMs / 2);
    expect(halfway[0]).toBeGreaterThan(0.2);
    expect(halfway[0]).toBeLessThan(0.8);
    near(run(follow, head(1, 0), halfway, t + FOLLOW.settleMs + 500, 2000), [1, 1.45, -0.55]);
  });

  test('after turning away, it comes round to keep its place relative to the gaze', () => {
    const follow = new LazyFollow();
    follow.anchor(head(0, 0), ahead, 0);
    // A quarter turn to the left (yaw +90°): ahead is now -X.
    near(run(follow, head(0, 0, Math.PI / 2), ahead, 20, 3000), [-0.55, 1.45, 0]);
  });

  test('a place the user chose is kept relative to them', () => {
    const follow = new LazyFollow();
    // The user moved the window 0.3 m to their right.
    follow.anchor(head(0, 0), [0.3, 1.45, -0.55], 0);
    near(run(follow, head(0, 2), [0.3, 1.45, -0.55], 20, 3000), [0.3, 1.45, 1.45]);
  });

  test('a head that moves again while the window travels is followed to where it stops', () => {
    const follow = new LazyFollow();
    follow.anchor(head(0, 0), ahead, 0);
    let at = run(follow, head(1, 0), ahead, 20, FOLLOW.settleMs + 200);
    at = run(follow, head(1.5, 0), at, FOLLOW.settleMs + 240, 3000);
    near(at, [1.5, 1.45, -0.55]);
  });
});
