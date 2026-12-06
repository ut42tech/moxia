import { describe, expect, test } from 'vite-plus/test';
import { galleryGrid, GRID, shareButtons } from './gallery-grid';

describe('galleryGrid (spec 0011 Behavior 4)', () => {
  test('two columns in a narrow page, three in a wide one; cells keep 3:2 pictures', () => {
    const narrow = galleryGrid(500);
    expect(narrow.columns).toBe(2);
    expect(narrow.cellWidth).toBe((500 - GRID.gap) / 2);
    expect(narrow.imageHeight).toBe(Math.round(narrow.cellWidth / 1.5));
    expect(Number.isInteger(galleryGrid(777).cellWidth)).toBe(true);
    expect(galleryGrid(800).columns).toBe(3);
  });

  test('cells go left to right, then down', () => {
    const grid = galleryGrid(500);
    expect(grid.at(0)).toEqual({ x: 0, y: 0 });
    expect(grid.at(1)).toEqual({ x: grid.cellWidth + GRID.gap, y: 0 });
    expect(grid.at(2)).toEqual({ x: 0, y: grid.cellHeight + GRID.gap });
    expect(grid.height(3)).toBe(grid.cellHeight * 2 + GRID.gap);
    expect(grid.height(0)).toBe(0);
  });
});

describe('shareButtons', () => {
  const grid = galleryGrid(500);
  const shareable = (n: number) => Array.from({ length: n }, () => true);

  test('a button per shareable cell whose button is wholly in view, placed under its picture', () => {
    const buttons = shareButtons(grid, [true, false, true], 0, 2000, 12);
    expect(buttons.map((b) => b.index)).toEqual([0, 2]);
    const at = grid.at(2);
    expect(buttons[1]).toEqual({
      slot: 1,
      index: 2,
      left: at.x + grid.cellWidth - GRID.button.width,
      top: at.y + grid.cellHeight - GRID.button.height,
    });
  });

  test('scrolled: positions move up, and buttons out of view are left out', () => {
    const view = grid.cellHeight;
    const buttons = shareButtons(grid, shareable(6), grid.cellHeight + GRID.gap, view, 12);
    expect(buttons.map((b) => b.index)).toEqual([2, 3]);
    expect(buttons[0]?.top).toBe(grid.cellHeight - GRID.button.height);
  });

  test('never more buttons than the pool', () => {
    expect(shareButtons(grid, shareable(40), 0, 100_000, 12)).toHaveLength(12);
  });
});
