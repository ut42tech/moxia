import { TEST_OBJECT_ID, type ItemState, type Pose } from '@moxia/protocol';

const KEY = TEST_OBJECT_ID;

/** Where the cube starts: 1 m in front of the room origin, about table height. */
const START: ItemState = {
  itemId: TEST_OBJECT_ID,
  position: [0, 1, -1],
  quaternion: [0, 0, 0, 1],
  heldBy: null,
  content: { kind: 'cube' },
};

/**
 * The room's one shared item for now (spec 0001): a cube with one holder at a time. Its
 * state is session state in the DO's storage (ADR 0010), so it survives hibernation; it is
 * cleared when the room empties (spec 0002 behavior 6). The DO's input gate keeps each
 * check-and-write whole.
 */
export class TestObject {
  private cached: ItemState | null = null;

  constructor(private readonly storage: DurableObjectStorage) {}

  async state(): Promise<ItemState> {
    // A cube stored before items had `content` (protocol 4) gets it from START.
    this.cached ??= { ...START, ...(await this.storage.get<ItemState>(KEY)) };
    return this.cached;
  }

  /** Null when someone already holds it. */
  async grab(connectionId: string): Promise<ItemState | null> {
    const current = await this.state();
    if (current.heldBy !== null) return null;
    return this.write({ ...current, heldBy: connectionId });
  }

  /** Null unless `connectionId` holds it. */
  async move(connectionId: string, pose: Pose): Promise<ItemState | null> {
    const current = await this.state();
    if (current.heldBy !== connectionId) return null;
    return this.write({ ...current, ...pose });
  }

  /** Null unless `connectionId` holds it. */
  async release(connectionId: string, pose: Pose): Promise<ItemState | null> {
    const current = await this.state();
    if (current.heldBy !== connectionId) return null;
    return this.write({ ...current, ...pose, heldBy: null });
  }

  /** Lets go in place if `connectionId` held it (it left); null otherwise. */
  async dropHeldBy(connectionId: string): Promise<ItemState | null> {
    const current = await this.state();
    if (current.heldBy !== connectionId) return null;
    return this.write({ ...current, heldBy: null });
  }

  async clear(): Promise<void> {
    this.cached = null;
    await this.storage.delete(KEY);
  }

  private async write(next: ItemState): Promise<ItemState> {
    this.cached = next;
    await this.storage.put(KEY, next);
    return next;
  }
}
