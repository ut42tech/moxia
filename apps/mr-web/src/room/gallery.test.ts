import { describe, expect, test } from 'vite-plus/test';
import type { GalleryImage, ImageOutput } from '@moxia/protocol';
import { Gallery } from './gallery';

const here = { roomId: 'r1', roomTitle: '研究室' };
const out = (over: Partial<ImageOutput>): ImageOutput => ({
  requestId: 'q1',
  kind: 'image',
  status: 'pending',
  imageId: 'i1',
  reason: null,
  ...over,
});
const stored = (over: Partial<GalleryImage>): GalleryImage => ({
  id: 'i0',
  roomId: 'r0',
  roomTitle: null,
  status: 'done',
  reason: null,
  prompt: '森',
  aspect: 1.5,
  requestedAt: 10,
  ...over,
});

describe('Gallery', () => {
  test('pending then done in place, newest first', () => {
    const g = new Gallery(here, () => 100);
    g.load({ images: [stored({})], next: null });
    g.apply(out({}));
    expect(g.items.map((i) => [i.imageId, i.status])).toEqual([
      ['i1', 'pending'],
      ['i0', 'done'],
    ]);
    expect(g.items[0]).toMatchObject({ roomId: 'r1', roomTitle: '研究室', requestedAt: 100 });
    g.apply(out({ status: 'done' }));
    expect(g.items.map((i) => [i.imageId, i.status])).toEqual([
      ['i1', 'done'],
      ['i0', 'done'],
    ]);
  });

  test('a busy refusal shows a slot of its own with the reason', () => {
    const g = new Gallery(here, () => 100);
    g.apply(out({ requestId: 'q9', status: 'error', imageId: null, reason: 'busy' }));
    expect(g.items).toEqual([
      expect.objectContaining({
        key: 'request:q9',
        imageId: null,
        status: 'error',
        reason: 'busy',
      }),
    ]);
  });

  test('a page loaded after a live pending does not duplicate it, and keeps the newer state', () => {
    const g = new Gallery(here, () => 100);
    g.apply(out({ status: 'done' }));
    g.load({ images: [stored({ id: 'i1', status: 'pending', prompt: '' })], next: 5 });
    expect(g.items).toHaveLength(1);
    expect(g.items[0]).toMatchObject({ imageId: 'i1', status: 'done' });
    expect(g.next).toBe(5);
  });

  test('a page fills in the prompt of a live picture', () => {
    const g = new Gallery(here, () => 100);
    g.apply(out({ status: 'done' }));
    g.load({ images: [stored({ id: 'i1', prompt: '海の教室' })], next: null });
    expect(g.items[0]).toMatchObject({ prompt: '海の教室' });
  });

  test('a drawing still pending after IMAGE_IN_PROGRESS_MS shows as failed, and done still wins', () => {
    let now = 1000;
    const g = new Gallery(here, () => now);
    g.apply(out({}));
    now += 300_001;
    expect(g.items[0]).toMatchObject({ status: 'error', reason: 'failed' });
    g.apply(out({ status: 'done' }));
    expect(g.items[0]).toMatchObject({ status: 'done' });
  });
});
