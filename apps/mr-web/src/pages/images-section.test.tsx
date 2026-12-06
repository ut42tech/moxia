import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import type { GalleryItem } from '../room/gallery';
import type { PanelState } from '../room/panels';
import { ImagesSection, type ImagesView } from './images-section';

afterEach(cleanup);

const item = (over: Partial<GalleryItem>): GalleryItem => ({
  key: over.imageId ?? 'k',
  imageId: 'i1',
  status: 'done',
  reason: null,
  prompt: '森の中の教室',
  roomId: 'r1',
  roomTitle: '研究室',
  requestedAt: 0,
  ...over,
});

const panel: PanelState = {
  itemId: 'p1',
  position: [0, 1, -1],
  quaternion: [0, 0, 0, 1],
  heldBy: null,
  content: { kind: 'image', imageId: 'i1', aspect: 1.5, sharedBy: '上原', width: 0.6 },
};

function fakeImages(items: GalleryItem[], panels: PanelState[] = []) {
  const listeners = new Set<() => void>();
  const images: Omit<ImagesView, 'items' | 'version'> & {
    items: GalleryItem[];
    version: number;
    changed(): void;
  } = {
    version: 0,
    items,
    panels,
    hasMore: false,
    draw: vi.fn(),
    share: vi.fn(),
    deletePanel: vi.fn(),
    loadMore: vi.fn(async () => {}),
    url: async (id) => `blob:${id}`,
    subscribe: (l) => (listeners.add(l), () => listeners.delete(l)),
    changed: () => {
      images.version++;
      listeners.forEach((l) => l());
    },
  };
  return images;
}

describe('ImagesSection (spec 0011, the room page)', () => {
  test('画像 asks for a drawing, and the first page loads', async () => {
    const images = fakeImages([]);
    render(<ImagesSection images={images} />);
    await userEvent.click(screen.getByRole('button', { name: '画像' }));
    expect(images.draw).toHaveBeenCalledTimes(1);
    expect(images.loadMore).toHaveBeenCalledTimes(1);
  });

  test('slots say what they are; only a finished picture can be shared', async () => {
    const images = fakeImages([
      item({ imageId: 'a', key: 'a', status: 'pending' }),
      item({ imageId: null, key: 'request:q', status: 'error', reason: 'busy' }),
      item({ imageId: 'c', key: 'c', status: 'error', reason: 'no-conversation' }),
      item({ imageId: 'd', key: 'd', status: 'error', reason: 'failed' }),
      item({ imageId: 'e', key: 'e' }),
    ]);
    render(<ImagesSection images={images} />);
    const gallery = screen.getByRole('list', { name: 'ギャラリー' });
    expect(within(gallery).getByText('描いています…')).toBeDefined();
    expect(within(gallery).getByText('同時に描けるのは10枚までです')).toBeDefined();
    expect(within(gallery).getByText('まだ会話がありません。')).toBeDefined();
    expect(within(gallery).getByText('描けませんでした')).toBeDefined();
    const shares = within(gallery).getAllByRole('button', { name: '共有' });
    expect(shares).toHaveLength(1);
    await userEvent.click(shares[0] as HTMLElement);
    expect(images.share).toHaveBeenCalledWith('e');
  });

  test('a panel shows who shared it; 削除 asks, and only the confirmation deletes', async () => {
    const images = fakeImages([], [panel]);
    render(<ImagesSection images={images} />);
    const space = screen.getByRole('list', { name: '空間の画像' });
    expect(within(space).getByText('上原さんが共有')).toBeDefined();
    await userEvent.click(within(space).getByRole('button', { name: '削除' }));
    expect(images.deletePanel).not.toHaveBeenCalled();
    const confirm = screen.getByRole('alertdialog');
    expect(within(confirm).getByText('この画像を空間から削除しますか？')).toBeDefined();
    await userEvent.click(within(confirm).getByRole('button', { name: 'キャンセル' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(images.deletePanel).not.toHaveBeenCalled();
    await userEvent.click(within(space).getByRole('button', { name: '削除' }));
    await userEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: '削除' }),
    );
    expect(images.deletePanel).toHaveBeenCalledWith('p1');
  });

  test('redraws when the images change', async () => {
    const images = fakeImages([]);
    render(<ImagesSection images={images} />);
    images.items = [item({ imageId: 'z', key: 'z', status: 'pending' })];
    act(() => images.changed());
    expect(await screen.findByText('描いています…')).toBeDefined();
  });
});
