import { describe, expect, test } from 'vite-plus/test';
import type { GalleryItem } from '../room/gallery';
import { CELL, galleryLayout, galleryPage, GALLERY_POOL, PAGER_ROW } from './gallery-pages';

const item = (n: number, over: Partial<GalleryItem> = {}): GalleryItem => ({
  key: `k${n}`,
  imageId: `i${n}`,
  status: 'done',
  reason: null,
  prompt: '',
  roomId: 'r',
  roomTitle: null,
  requestedAt: new Date(2026, 11, 6, 18, n).getTime(),
  ...over,
});

describe('galleryLayout (spec 0011 Behavior 4)', () => {
  test('three columns, as many rows of the pool as fit, 3:2 pictures', () => {
    const layout = galleryLayout(600, 700);
    expect(layout.columns).toBe(3);
    expect(layout.rows).toBe(2);
    expect(layout.imageHeight).toBe(Math.round(layout.cellWidth / 1.5));
    expect(layout.perPage).toBe(6);
  });

  test('a short window shows one row; never more cells than the pool', () => {
    expect(galleryLayout(600, 260).rows).toBe(1);
    expect(galleryLayout(600, 5000).perPage).toBeLessThanOrEqual(GALLERY_POOL);
  });

  test('fewer columns when cells would be narrower than a Share button allows', () => {
    expect(galleryLayout(3 * CELL.minWidth + 2 * CELL.gap, 700).columns).toBe(3);
    expect(galleryLayout(3 * CELL.minWidth + 2 * CELL.gap - 1, 700).columns).toBe(2);
    expect(galleryLayout(2 * CELL.minWidth + CELL.gap - 1, 700).columns).toBe(1);
    expect(galleryLayout(60, 700).columns).toBe(1);
  });

  test('the narrowest window: cells and the pager under them fit', () => {
    // WINDOW_LIMITS' smallest window with the icon-only menu: 264 × 352 for the page.
    const width = 264;
    const height = 352;
    const layout = galleryLayout(width, height);
    expect(layout.columns).toBe(2);
    expect(layout.cellWidth).toBeGreaterThanOrEqual(CELL.minWidth);
    expect(layout.columns * layout.cellWidth + (layout.columns - 1) * CELL.gap).toBeLessThanOrEqual(
      width,
    );
    expect(
      layout.rows * layout.cellHeight + (layout.rows - 1) * CELL.gap + PAGER_ROW,
    ).toBeLessThanOrEqual(height);
  });

  test('one column takes up to the whole pool in rows', () => {
    expect(galleryLayout(200, 5000).perPage).toBe(GALLERY_POOL);
  });
});

describe('galleryPage', () => {
  const items = Array.from({ length: 8 }, (_, n) => item(n));

  test('a page of cells: picture, time and whether it can be shared', () => {
    const page = galleryPage([item(0), item(1, { status: 'pending' })], 0, 6);
    expect(page.cells).toEqual([
      { imageId: 'i0', time: '12/6 18:00', text: null, shareable: true },
      { imageId: null, time: '12/6 18:01', text: 'Drawing...', shareable: false },
    ]);
    expect(page.label).toBe('1/1');
  });

  test('pages with their label, and whether there is one before or after', () => {
    expect(galleryPage(items, 0, 6)).toMatchObject({
      page: 0,
      label: '1/2',
      prev: false,
      next: true,
    });
    const last = galleryPage(items, 1, 6);
    expect(last.cells).toHaveLength(2);
    expect(last).toMatchObject({ label: '2/2', prev: true, next: false });
  });

  test('a page past the end shows the last one', () => {
    expect(galleryPage(items, 9, 6).page).toBe(1);
    expect(galleryPage([], 3, 6)).toMatchObject({ page: 0, label: '0/0', cells: [] });
  });

  test('failures say why, in English (UIKit has no Japanese yet)', () => {
    const texts = [
      item(0, { status: 'error', reason: 'busy' }),
      item(1, { status: 'error', reason: 'no-conversation' }),
      item(2, { status: 'error', reason: 'failed' }),
    ].map((i) => galleryPage([i], 0, 6).cells[0]?.text);
    expect(texts).toEqual(['10 at once at most', 'Nothing said yet', 'Could not draw']);
  });
});
