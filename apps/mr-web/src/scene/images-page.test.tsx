import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import type { GalleryItem } from '../room/gallery';
import { galleryGrid } from './gallery-grid';
import { ImagesPage } from './images-page';

afterEach(cleanup);

const item = (over: Partial<GalleryItem>): GalleryItem => ({
  key: over.imageId ?? 'k',
  imageId: 'i1',
  status: 'done',
  reason: null,
  prompt: '',
  roomId: 'r1',
  roomTitle: '研究室',
  requestedAt: new Date(2026, 11, 6, 18, 20).getTime(),
  ...over,
});

describe('ImagesPage (spec 0011)', () => {
  test('each cell at its grid place: a picture, or what the slot says, and room and time', async () => {
    const items = [
      item({ imageId: 'a', key: 'a' }),
      item({ imageId: 'b', key: 'b', status: 'pending' }),
      item({ imageId: null, key: 'request:q', status: 'error', reason: 'busy' }),
    ];
    render(<ImagesPage items={items} width={500} url={async (id) => `blob:${id}`} />);
    const grid = galleryGrid(500);
    const cells = document.querySelectorAll<HTMLElement>('[data-gallery-cell]');
    expect(cells).toHaveLength(3);
    expect(cells[1]?.style.left).toBe(`${grid.at(1).x}px`);
    expect(cells[2]?.style.top).toBe(`${grid.at(2).y}px`);
    expect(screen.getByText('描いています…')).toBeDefined();
    expect(screen.getByText('同時に描けるのは10枚までです')).toBeDefined();
    expect(screen.getAllByText('研究室 · 12/6 18:20')).toHaveLength(3);
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLImageElement>('img')?.getAttribute('src')).toBe('blob:a'),
    );
  });

  test('says so when there are no pictures yet', () => {
    render(<ImagesPage items={[]} width={500} url={async () => ''} />);
    expect(screen.getByText('まだ画像はありません。Draw で描けます')).toBeDefined();
  });

  test('no buttons: Share is UIKit (ADR 0030)', () => {
    render(<ImagesPage items={[item({})]} width={500} url={async () => 'blob:x'} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
