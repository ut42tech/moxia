import type { GalleryStatus, PanelStatus, WindowStatus } from '../room/room-status';

/**
 * Where the user's window is and which page it shows, and where the palm's button is while it
 * shows, for the page's status text (the end-to-end tests read it).
 * The window's system sets it every frame; listeners hear only of changes at the status's
 * precision (centimetres).
 */
export class WindowReport {
  value: WindowStatus | null = null;
  /** The palm's button's centre while it shows (spec 0010), else null. */
  palm: readonly number[] | null = null;
  private key = 'hidden';
  private palmKey = 'hidden';
  /**
   * The gallery page, its Share buttons and the share confirmation's buttons while the Images
   * page shows (spec 0011).
   */
  gallery: GalleryStatus | null = null;
  private galleryKey = 'hidden';
  /** The shared panels in view, as drawn (spec 0011). */
  panels: PanelStatus[] = [];
  private panelsKey = '';
  private readonly listeners = new Set<() => void>();

  set(value: WindowStatus | null): void {
    const key =
      value === null
        ? 'hidden'
        : [...value.position, value.widthM, value.heightM].map((n) => n.toFixed(2)).join(' ') +
          ` ${value.page}`;
    if (key === this.key) return;
    this.key = key;
    this.value = value;
    for (const listener of this.listeners) listener();
  }

  setPalm(position: readonly number[] | null): void {
    const key = position === null ? 'hidden' : position.map((n) => n.toFixed(2)).join(' ');
    if (key === this.palmKey) return;
    this.palmKey = key;
    this.palm = position;
    for (const listener of this.listeners) listener();
  }

  setGallery(gallery: GalleryStatus | null): void {
    const points = (list: readonly (readonly number[])[]) =>
      list
        .flat()
        .map((n) => n.toFixed(2))
        .join(' ');
    const key =
      gallery === null
        ? 'hidden'
        : `${gallery.label} ${points(gallery.shares)}` +
          (gallery.asking ? ` asking ${points([gallery.asking.yes, gallery.asking.no])}` : '');
    if (key === this.galleryKey) return;
    this.galleryKey = key;
    this.gallery = gallery;
    for (const listener of this.listeners) listener();
  }

  setPanels(panels: PanelStatus[]): void {
    const key = panels
      .map(
        (p) =>
          [
            p.itemId,
            p.width,
            ...[p.position, p.delete, p.confirmDelete, p.cancel, p.bar, p.resize].flat(),
          ]
            .map((n) => (typeof n === 'number' ? n.toFixed(2) : n))
            .join(' ') + (p.confirming ? ' asking' : ''),
      )
      .join('|');
    if (key === this.panelsKey) return;
    this.panelsKey = key;
    this.panels = panels;
    for (const listener of this.listeners) listener();
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
