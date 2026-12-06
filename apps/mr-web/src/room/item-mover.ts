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
  /** The width last sent with a move, for a release whose pose is not finite. */
  private lastWidth: number | undefined;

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

  /** `width` resizes a panel as it moves (spec 0011). */
  moved(pose: Pose, nowMs: number, width?: number): void {
    if (!this.holding || this.grabUnanswered || !isFinitePose(pose)) return;
    if (nowMs - this.lastMoveAt < MIN_INTERVAL_MS) return;
    this.lastMoveAt = nowMs;
    this.lastGood = pose;
    this.lastWidth = width;
    this.send({ type: 'move', itemId: this.itemId, ...pose, ...sized(width) });
  }

  released(pose: Pose, width?: number): void {
    const wasHolding = this.holding && !this.grabUnanswered;
    this.holding = false;
    if (!wasHolding) return;
    const good = isFinitePose(pose);
    const at = good ? pose : this.lastGood;
    if (at === null) return;
    const size = good ? width : this.lastWidth;
    this.send({ type: 'release', itemId: this.itemId, ...at, ...sized(size) });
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

/** The width field when there is one: a move without it leaves the size alone. */
function sized(width: number | undefined): { width?: number } {
  return width === undefined ? {} : { width };
}
