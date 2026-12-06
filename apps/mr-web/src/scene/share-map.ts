import type { GalleryItem } from '../room/gallery';
import { type GalleryGrid, type ShareButton, shareButtons } from './gallery-grid';

/**
 * Which picture each of the window's Share buttons shares (spec 0011). It goes by the items
 * of the last render, the ones drawn under the buttons, never by a newer list the HTML has
 * not drawn yet: otherwise a new drawing that shifts the grid would, for a frame, make a
 * button share the picture next to the one shown (architecture rule 7).
 */
export class ShareMap {
  private items: GalleryItem[] = [];
  private targets: (string | null)[];

  constructor(private readonly pool: number) {
    this.targets = Array.from({ length: pool }, () => null);
  }

  /** The items the page was just rendered with. */
  rendered(items: GalleryItem[]): void {
    this.items = items;
  }

  /** The buttons in view, and which picture each slot now stands for. */
  layout(grid: GalleryGrid, scrollTop: number, viewHeight: number): ShareButton[] {
    const shareable = this.items.map((i) => i.status === 'done' && i.imageId !== null);
    const buttons = shareButtons(grid, shareable, scrollTop, viewHeight, this.pool);
    this.targets = Array.from({ length: this.pool }, () => null);
    for (const button of buttons)
      this.targets[button.slot] = this.items[button.index]?.imageId ?? null;
    return buttons;
  }

  /** No buttons: nothing to share (another page shows). */
  clear(): void {
    this.targets = Array.from({ length: this.pool }, () => null);
  }

  target(slot: number): string | null {
    return this.targets[slot] ?? null;
  }
}
