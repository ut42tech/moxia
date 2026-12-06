import type { ItemMessage, ItemState } from '@moxia/protocol';

/** A shared panel's width in the space, in metres (spec 0011). */
export const PANEL_WIDTH = 0.6;

/** A panel: an item whose content is a shared picture (spec 0011). */
export type PanelState = ItemState & { content: Extract<ItemState['content'], { kind: 'image' }> };

/**
 * The pictures shared into the room, without rendering (spec 0011), in the order they came.
 * A deleted panel stays gone: a late `item` for it is ignored.
 */
export class Panels {
  private readonly byId = new Map<string, PanelState>();
  private readonly removed = new Set<string>();
  /** Grows whenever a panel comes, changes or goes. */
  version = 0;

  get all(): PanelState[] {
    return [...this.byId.values()];
  }

  apply({ type: _type, ...state }: ItemMessage): void {
    if (state.content.kind !== 'image' || this.removed.has(state.itemId)) return;
    this.byId.set(state.itemId, state as PanelState);
    this.version++;
  }

  remove(itemId: string): void {
    this.removed.add(itemId);
    if (this.byId.delete(itemId)) this.version++;
  }
}
