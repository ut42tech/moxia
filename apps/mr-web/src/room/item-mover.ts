import { TEST_OBJECT_ID, type ClientMessage, type ItemState, type Pose } from '@moxia/protocol';
import { isFinitePose } from './pose';

const MIN_INTERVAL_MS = 50;

/**
 * Turns this client's grab of the shared item into messages, and reads the room's answer
 * (design: one holder at a time, decided by the room). Pure; the scene feeds it IWSDK's
 * grab events and the room's `item` states.
 * - `mine`: the room names this client the holder; its moves are sent.
 * - `refused`: this client grabbed it, but the room gave it to someone else; let go.
 * - `ignore`: an echo of this client's own moves after it let go; keep the local pose.
 * - `follow`: show the room's pose.
 */
export class ItemMover {
  /** A grab was sent and the room has not named a holder since. */
  private grabUnanswered = false;
  /** Holding it locally, as far as this client knows. */
  private holding = false;
  private lastMoveAt = -Infinity;
  private lastGood: Pose | null = null;

  constructor(
    private readonly send: (msg: Exclude<ClientMessage, { type: 'hello' }>) => void,
    private readonly selfId: () => string | null,
    /** The item this mover is for: the cube, or a shared panel (spec 0011). */
    private readonly itemId: string = TEST_OBJECT_ID,
  ) {}

  grabbed(): void {
    this.grabUnanswered = true;
    this.holding = true;
    this.send({ type: 'grab', itemId: this.itemId });
  }

  moved(pose: Pose, nowMs: number): void {
    if (!this.holding || this.grabUnanswered || !isFinitePose(pose)) return;
    if (nowMs - this.lastMoveAt < MIN_INTERVAL_MS) return;
    this.lastMoveAt = nowMs;
    this.lastGood = pose;
    this.send({ type: 'move', itemId: this.itemId, ...pose });
  }

  released(pose: Pose): void {
    const wasHolding = this.holding && !this.grabUnanswered;
    this.holding = false;
    if (!wasHolding) return;
    const at = isFinitePose(pose) ? pose : this.lastGood;
    if (at === null) return;
    this.send({ type: 'release', itemId: this.itemId, ...at });
  }

  itemChanged(state: ItemState): 'mine' | 'refused' | 'ignore' | 'follow' {
    const self = this.selfId();
    const answered = this.grabUnanswered && state.heldBy !== null;
    if (answered) this.grabUnanswered = false;
    if (self !== null && state.heldBy === self) {
      if (this.holding) {
        if (answered) this.lastGood = { position: state.position, quaternion: state.quaternion };
        return 'mine';
      }
      if (!answered) return 'ignore';
      // Let go before the room answered: hand it back where the room has it.
      this.send({
        type: 'release',
        itemId: this.itemId,
        position: state.position,
        quaternion: state.quaternion,
      });
      return 'follow';
    }
    if (answered && this.holding) {
      this.holding = false;
      return 'refused';
    }
    return 'follow';
  }
}
