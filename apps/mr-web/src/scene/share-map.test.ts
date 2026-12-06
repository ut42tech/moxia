import { describe, expect, test } from 'vite-plus/test';
import type { GalleryItem } from '../room/gallery';
import { galleryGrid } from './gallery-grid';
import { ShareMap } from './share-map';

const item = (imageId: string, status: GalleryItem['status'] = 'done'): GalleryItem => ({
  key: imageId,
  imageId,
  status,
  reason: null,
  prompt: '',
  roomId: 'r',
  roomTitle: null,
  requestedAt: 0,
});

describe('ShareMap (spec 0011, architecture rule 7)', () => {
  test('each button shares the picture drawn under it in the last render, not a newer list', () => {
    const map = new ShareMap(12);
    map.rendered([item('a'), item('b')]);
    const grid = galleryGrid(500);
    // A newer list (a drawing added at the top) has not been drawn yet: the map ignores it.
    const buttons = map.layout(grid, 0, 2000);
    expect(buttons.map((b) => map.target(b.slot))).toEqual(['a', 'b']);
    expect(map.target(5)).toBeNull();
  });

  test('a cell that cannot be shared has no button', () => {
    const map = new ShareMap(12);
    map.rendered([item('p', 'pending'), item('a')]);
    const buttons = map.layout(galleryGrid(500), 0, 2000);
    expect(buttons.map((b) => [b.index, map.target(b.slot)])).toEqual([[1, 'a']]);
  });
});
