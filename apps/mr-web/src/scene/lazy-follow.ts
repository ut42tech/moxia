type V = [number, number, number];

/** A head's place, and its heading: the turn about the vertical (0 looks along -Z). */
export interface HeadPose {
  position: V;
  yaw: number;
}

/**
 * When a window follows (spec 0010): after the head has moved this far or turned this much
 * from where the window was last placed, and has then been still (slower than these speeds)
 * for `settleMs`, the window travels back over `durationMs`.
 */
export const FOLLOW = {
  distanceM: 0.4,
  angleRad: (35 * Math.PI) / 180,
  stillMps: 0.15,
  stillRadps: 0.35,
  settleMs: 500,
  durationMs: 800,
};

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const turnBy = ([x, y, z]: V, yaw: number): V => {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [x * c + z * s, y, -x * s + z * c];
};
const angleBetween = (a: number, b: number) =>
  Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const distance = (a: V, b: V) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * A window that lazily follows its user (spec 0010): it keeps its place relative to the
 * head (where it was put, or where the user moved it), but only catches up once the user has
 * walked or turned away and stopped, easing in and out, so it never moves under a hand that
 * is using it or while the user is on the move. Pure: the window applies the centre.
 */
export class LazyFollow {
  /** The window's centre in the head's frame (heading removed). */
  private offset: V = [0, 0, 0];
  private anchorHead: HeadPose = { position: [0, 0, 0], yaw: 0 };
  private last: { head: HeadPose; at: number } | null = null;
  private stillSince = 0;
  private travel: { from: V; start: number } | null = null;

  /** The window is at `centre` for `head`, by placement or by the user: keep that relation. */
  anchor(head: HeadPose, centre: V, now: number): void {
    const relative: V = [
      centre[0] - head.position[0],
      centre[1] - head.position[1],
      centre[2] - head.position[2],
    ];
    this.offset = turnBy(relative, -head.yaw);
    this.anchorHead = head;
    this.travel = null;
    this.stillSince = now;
  }

  /** The window's centre for this frame when it travels, or null where it stays. */
  update(head: HeadPose, centre: V, now: number): V | null {
    this.trackStillness(head, now);
    const target = this.target(head);
    if (this.travel !== null) {
      const t = Math.min(1, (now - this.travel.start) / FOLLOW.durationMs);
      const k = ease(t);
      const from = this.travel.from;
      const at: V = [0, 1, 2].map((i) => from[i]! + (target[i]! - from[i]!) * k) as V;
      if (t === 1) this.anchor(head, target, now);
      return at;
    }
    const away =
      distance(head.position, this.anchorHead.position) > FOLLOW.distanceM ||
      angleBetween(head.yaw, this.anchorHead.yaw) > FOLLOW.angleRad;
    if (!away || now - this.stillSince < FOLLOW.settleMs) return null;
    this.travel = { from: centre, start: now };
    return centre;
  }

  private target(head: HeadPose): V {
    const [x, y, z] = turnBy(this.offset, head.yaw);
    return [head.position[0] + x, head.position[1] + y, head.position[2] + z];
  }

  private trackStillness(head: HeadPose, now: number): void {
    const last = this.last;
    this.last = { head, at: now };
    if (last === null) return;
    const dt = (now - last.at) / 1000;
    if (dt <= 0) return;
    const speed = distance(head.position, last.head.position) / dt;
    const turning = angleBetween(head.yaw, last.head.yaw) / dt;
    if (speed > FOLLOW.stillMps || turning > FOLLOW.stillRadps) this.stillSince = now;
  }
}
