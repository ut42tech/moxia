import { describe, expect, test } from 'vite-plus/test';
import type { ItemMessage } from '@moxia/protocol';
import { Panels } from './panels';

const item = (itemId: string, x = 0): ItemMessage => ({
  type: 'item',
  itemId,
  position: [x, 1.6, 0],
  quaternion: [0, 0, 0, 1],
  heldBy: null,
  content: { kind: 'image', imageId: 'i1', aspect: 1.5, sharedBy: '上原', width: 0.6 },
});

describe('Panels', () => {
  test('keeps the latest state of each panel, in the order they came', () => {
    const p = new Panels();
    p.apply(item('a'));
    p.apply(item('b'));
    p.apply(item('a', 1));
    expect(p.all.map((s) => [s.itemId, s.position[0]])).toEqual([
      ['a', 1],
      ['b', 0],
    ]);
  });

  test('a removed panel stays removed when a late item for it arrives', () => {
    const p = new Panels();
    p.apply(item('a'));
    p.remove('a');
    p.apply(item('a', 2));
    expect(p.all).toEqual([]);
  });
});
