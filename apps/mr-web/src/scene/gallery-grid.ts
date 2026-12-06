/**
 * The Images page's grid (spec 0011 Behavior 4), in CSS px of the drawn HTML (= UIKit units
 * in the window). The HTML places each cell where `at` says, and the window lays its UIKit
 * Share buttons over the same places, so the two never drift apart.
 */
export const GRID = {
  gap: 16,
  /** Wider than this, three columns. */
  threeColumnsFrom: 720,
  /** Under the picture: one line of room and time. */
  label: 26,
  /** The Share button's place at the bottom right of a cell. */
  button: { width: 110, height: 44 },
  /** Between the label and the button row. */
  spacing: 6,
} as const;

export interface GalleryGrid {
  columns: number;
  cellWidth: number;
  imageHeight: number;
  cellHeight: number;
  /** A cell's top-left corner. */
  at(index: number): { x: number; y: number };
  /** The grid's height for `count` cells. */
  height(count: number): number;
}

export function galleryGrid(width: number): GalleryGrid {
  const columns = width >= GRID.threeColumnsFrom ? 3 : 2;
  // Whole pixels, so the HTML and the UIKit buttons over it land on the same ones.
  const cellWidth = Math.floor((width - GRID.gap * (columns - 1)) / columns);
  const imageHeight = Math.round(cellWidth / 1.5);
  const cellHeight = imageHeight + GRID.label + GRID.spacing + GRID.button.height;
  return {
    columns,
    cellWidth,
    imageHeight,
    cellHeight,
    at: (index) => ({
      x: (index % columns) * (cellWidth + GRID.gap),
      y: Math.floor(index / columns) * (cellHeight + GRID.gap),
    }),
    height: (count) => {
      const rows = Math.ceil(count / columns);
      return rows === 0 ? 0 : rows * cellHeight + (rows - 1) * GRID.gap;
    },
  };
}

/** One UIKit Share button over a cell: which pool slot, which gallery index, where in view. */
export interface ShareButton {
  slot: number;
  index: number;
  left: number;
  top: number;
}

/**
 * The Share buttons to show (spec 0011): one for each shareable cell whose button is wholly
 * in view (UIKit does not clip drawn HTML, so a button is shown whole or not at all), at
 * most `pool` of them, positioned in the view scrolled to `scrollTop`.
 */
export function shareButtons(
  grid: GalleryGrid,
  shareable: boolean[],
  scrollTop: number,
  viewHeight: number,
  pool: number,
): ShareButton[] {
  const buttons: ShareButton[] = [];
  for (let index = 0; index < shareable.length && buttons.length < pool; index++) {
    if (!shareable[index]) continue;
    const { x, y } = grid.at(index);
    const top = y + grid.cellHeight - GRID.button.height - scrollTop;
    if (top < 0 || top + GRID.button.height > viewHeight) continue;
    buttons.push({
      slot: buttons.length,
      index,
      left: x + grid.cellWidth - GRID.button.width,
      top,
    });
  }
  return buttons;
}
