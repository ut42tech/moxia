import { TEST_OBJECT_ID, type ClientMessage, type ItemState, type Pose } from '@moxia/protocol';

const MIN_INTERVAL_MS = 50;

/**
 * Turns this client's grab of the shared item into messages, and reads the room's answer
 * (design: one holder at a time, decided by the room). Pure; the scene feeds it IWSDK's
 * grab events and the room's `item` states.
 * - `mine`: the room names this client the holder; its moves are sent.
 * - `refused`: this client grabbed it, but the room gave it to someone else; let go.
 * - `follow`: show the room's pose.
 */
export class ItemMover {
  private asked = false;
  private holding = false;
  private lastMoveAt = -Infinity;

  constructor(
    private readonly send: (msg: Exclude<ClientMessage, { type: 'hello' }>) => void,
    private readonly selfId: () => string | null,
  ) {}

  grabbed(): void {
    this.asked = true;
    this.send({ type: 'grab', itemId: TEST_OBJECT_ID });
  }

  moved(pose: Pose, nowMs: number): void {
    if (!this.holding || nowMs - this.lastMoveAt < MIN_INTERVAL_MS) return;
    this.lastMoveAt = nowMs;
    this.send({ type: 'move', itemId: TEST_OBJECT_ID, ...pose });
  }

  released(pose: Pose): void {
    this.asked = false;
    if (!this.holding) return;
    this.holding = false;
    this.send({ type: 'release', itemId: TEST_OBJECT_ID, ...pose });
  }

  itemChanged(state: ItemState): 'mine' | 'refused' | 'follow' {
    const self = this.selfId();
    if (self !== null && state.heldBy === self) {
      if (!this.asked) {
        // Let go before the room answered: hand it back where the room has it.
        this.holding = false;
        this.send({
          type: 'release',
          itemId: TEST_OBJECT_ID,
          position: state.position,
          quaternion: state.quaternion,
        });
        return 'follow';
      }
      this.holding = true;
      return 'mine';
    }
    this.holding = false;
    if (this.asked && state.heldBy !== null) {
      this.asked = false;
      return 'refused';
    }
    return 'follow';
  }
}
