import type { ItemState, Pose } from '@moxia/protocol';

const KEY = 'panels';

/**
 * The pictures shared into the room (spec 0011): panels anyone can move, one holder at a
 * time, and anyone can delete. Session state in the DO's storage (ADR 0010), in the order
 * they were shared, so it survives hibernation; cleared when the room empties. The DO's
 * input gate keeps each check-and-write whole.
 */
export class SharedPanels {
  private cached: Map<string, ItemState> | null = null;

  constructor(private readonly storage: DurableObjectStorage) {}

  async all(): Promise<ItemState[]> {
    return [...(await this.load()).values()];
  }

  async add(state: ItemState): Promise<ItemState> {
    return this.write(state);
  }

  /** Null when it is gone or someone else holds it. */
  async grab(itemId: string, connectionId: string): Promise<ItemState | null> {
    const current = (await this.load()).get(itemId);
    if (current === undefined || current.heldBy !== null) return null;
    return this.write({ ...current, heldBy: connectionId });
  }

  /** Null unless `connectionId` holds it. */
  async move(itemId: string, connectionId: string, pose: Pose): Promise<ItemState | null> {
    const current = (await this.load()).get(itemId);
    if (current === undefined || current.heldBy !== connectionId) return null;
    return this.write({ ...current, ...pose });
  }

  /** Null unless `connectionId` holds it. */
  async release(itemId: string, connectionId: string, pose: Pose): Promise<ItemState | null> {
    const current = (await this.load()).get(itemId);
    if (current === undefined || current.heldBy !== connectionId) return null;
    return this.write({ ...current, ...pose, heldBy: null });
  }

  /** Lets go in place of everything `connectionId` held (it left); returns what changed. */
  async dropHeldBy(connectionId: string): Promise<ItemState[]> {
    const dropped: ItemState[] = [];
    for (const panel of await this.all()) {
      if (panel.heldBy === connectionId) dropped.push(await this.write({ ...panel, heldBy: null }));
    }
    return dropped;
  }

  /** False when it was already gone. */
  async remove(itemId: string): Promise<boolean> {
    const panels = await this.load();
    if (!panels.delete(itemId)) return false;
    await this.storage.put(KEY, [...panels.values()]);
    return true;
  }

  async clear(): Promise<void> {
    this.cached = null;
    await this.storage.delete(KEY);
  }

  private async load(): Promise<Map<string, ItemState>> {
    this.cached ??= new Map(
      ((await this.storage.get<ItemState[]>(KEY)) ?? []).map((p) => [p.itemId, p]),
    );
    return this.cached;
  }

  private async write(next: ItemState): Promise<ItemState> {
    const panels = await this.load();
    panels.set(next.itemId, next);
    await this.storage.put(KEY, [...panels.values()]);
    return next;
  }
}
