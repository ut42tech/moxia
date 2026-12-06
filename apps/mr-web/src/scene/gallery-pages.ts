import type { GalleryItem } from '../room/gallery';
import { UI } from './ui-strings';

/** How many cells the window's markup has (`cell-0`…), the most one page can show. */
export const GALLERY_POOL = 6;
const MAX_COLUMNS = 3;
/**
 * Between cells, and the cell's parts under its picture, in UIKit units (= CSS px). A cell is
 * never narrower than `minWidth` while there is more than one column: its Share button is
 * 110 wide (`.share`).
 */
export const CELL = { gap: 16, time: 28, share: 44, spacing: 6, minWidth: 120 } as const;
/** The pager's row under the cells (`.pager`, 40 high) and the gap above it. */
export const PAGER_ROW = 40 + CELL.gap;

export interface GalleryLayout {
  columns: number;
  rows: number;
  perPage: number;
  cellWidth: number;
  imageHeight: number;
  cellHeight: number;
}

/**
 * The Images page's grid for a page body of `width` × `height` (spec 0011 Behavior 4): as
 * many columns as fit cells of `CELL.minWidth` (three at most, one at least), as many rows
 * as fit above the pager (at least one), never more cells than the window has. Whole pixels.
 * Pages, not scrolling: UIKit would have to clip, which shifts per eye (ADR 0030).
 */
export function galleryLayout(width: number, height: number): GalleryLayout {
  const fits = (columns: number) => columns * CELL.minWidth + (columns - 1) * CELL.gap <= width;
  let columns = MAX_COLUMNS;
  while (columns > 1 && !fits(columns)) columns--;
  const cellWidth = Math.floor((width - CELL.gap * (columns - 1)) / columns);
  const imageHeight = Math.round(cellWidth / 1.5);
  const cellHeight = imageHeight + CELL.spacing + CELL.time + CELL.share;
  const fit = Math.floor((height - PAGER_ROW + CELL.gap) / (cellHeight + CELL.gap));
  const rows = Math.max(1, Math.min(fit, Math.floor(GALLERY_POOL / columns)));
  return { columns, rows, perPage: rows * columns, cellWidth, imageHeight, cellHeight };
}

/** One cell as the window shows it. */
export interface GalleryCell {
  /** The picture to show, or null when the cell shows `text` instead. */
  imageId: string | null;
  /** When it was asked for, `M/D HH:MM`. */
  time: string;
  text: string | null;
  shareable: boolean;
}

export interface GalleryPageView {
  /** The page shown, after clamping. */
  page: number;
  /** `n/total`, `0/0` for an empty gallery. */
  label: string;
  prev: boolean;
  next: boolean;
  cells: GalleryCell[];
}

function cellText({ status, reason }: GalleryItem): string | null {
  if (status === 'done') return null;
  if (status === 'pending') return UI.drawing;
  if (reason === 'busy') return UI.busy;
  if (reason === 'no-conversation') return UI.noConversation;
  return UI.couldNotDraw;
}

function time(at: number): string {
  const d = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Page `page` of `items` (newest first), `perPage` cells at a time. Pure. */
export function galleryPage(items: GalleryItem[], page: number, perPage: number): GalleryPageView {
  const pages = Math.ceil(items.length / perPage);
  const shown = Math.max(0, Math.min(page, pages - 1));
  const cells = items.slice(shown * perPage, (shown + 1) * perPage).map((item) => {
    const text = cellText(item);
    return {
      imageId: text === null ? item.imageId : null,
      time: time(item.requestedAt),
      text,
      shareable: text === null && item.imageId !== null,
    };
  });
  return {
    page: shown,
    label: pages === 0 ? '0/0' : `${shown + 1}/${pages}`,
    prev: shown > 0,
    next: shown < pages - 1,
    cells,
  };
}
