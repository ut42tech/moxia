import type { Pose } from '@moxia/protocol';
import { isFinitePose } from './pose';

const MIN_INTERVAL_MS = 50;
const HEARTBEAT_MS = 1000;
const MIN_MOVE_M = 0.001;
const MIN_TURN_RAD = (0.5 / 180) * Math.PI;

/**
 * When to send this client's head pose (design: at most 20 a second while it changes, and
 * at least once a second, so a client that joins sees everyone within a second). Pure;
 * the scene calls `update` every frame with the time in milliseconds.
 */
export class HeadSender {
  private last: Pose | null = null;
  private lastAt = 0;

  constructor(private readonly send: (pose: Pose) => void) {}

  update(pose: Pose, nowMs: number): void {
    if (!isFinitePose(pose)) return;
    const since = nowMs - this.lastAt;
    const due =
      this.last === null ||
      since >= HEARTBEAT_MS ||
      (since >= MIN_INTERVAL_MS && changed(this.last, pose));
    if (!due) return;
    this.last = { position: [...pose.position], quaternion: [...pose.quaternion] };
    this.lastAt = nowMs;
    this.send(pose);
  }
}

function changed(a: Pose, b: Pose): boolean {
  const [ax, ay, az] = a.position;
  const [bx, by, bz] = b.position;
  if (Math.hypot(ax - bx, ay - by, az - bz) >= MIN_MOVE_M) return true;
  const dot = Math.abs(a.quaternion.reduce((sum, v, i) => sum + v * b.quaternion[i], 0));
  return 2 * Math.acos(Math.min(1, dot)) >= MIN_TURN_RAD;
}
