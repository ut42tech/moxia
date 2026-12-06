import { describe, expect, test, vi } from 'vite-plus/test';
import type { GalleryPage, ItemMessage, Pose } from '@moxia/protocol';
import { Gallery } from '../room/gallery';
import { PANEL_WIDTH } from '@moxia/protocol';
import { Panels } from '../room/panels';
import { START } from '../room/panel-placement';
import { ImagesControl, type ImagesApi, type ImagesLink } from './images-control';

function fakeLink() {
  const listeners = new Set<() => void>();
  const link: ImagesLink & { changed(): void } = {
    gallery: new Gallery({ roomId: 'r1', roomTitle: null }),
    panels: new Panels(),
    requestImage: vi.fn(() => true),
    shareImage: vi.fn(),
    deletePanel: vi.fn(),
    onChange: (l) => (listeners.add(l), () => listeners.delete(l)),
    changed: () => listeners.forEach((l) => l()),
  };
  return link;
}

const page = (next: number | null, ids: string[]): GalleryPage => ({
  images: ids.map((id, i) => ({
    id,
    roomId: 'r1',
    roomTitle: null,
    status: 'done',
    reason: null,
    prompt: '',
    aspect: 1.5,
    requestedAt: 100 - i,
  })),
  next,
});

function fakeApi(pages: GalleryPage[]): ImagesApi & { asked: (number | null)[] } {
  const asked: (number | null)[] = [];
  return {
    asked,
    page: async (before) => {
      asked.push(before);
      return pages.shift() ?? page(null, []);
    },
    image: async () => new Blob([new Uint8Array([1])], { type: 'image/png' }),
  };
}

describe('ImagesControl', () => {
  test('loads the first page, then the next with its cursor, and tells listeners', async () => {
    const link = fakeLink();
    const api = fakeApi([page(5, ['a']), page(null, ['b'])]);
    const images = new ImagesControl(link, api, () => null);
    const heard = vi.fn();
    images.subscribe(heard);
    await images.loadMore();
    expect(images.items.map((i) => i.imageId)).toEqual(['a']);
    expect(images.hasMore).toBe(true);
    await images.loadMore();
    expect(api.asked).toEqual([null, 5]);
    expect(images.hasMore).toBe(false);
    expect(heard).toHaveBeenCalled();
  });

  test('draw asks the link', () => {
    const link = fakeLink();
    new ImagesControl(link, fakeApi([]), () => null).draw();
    expect(link.requestImage).toHaveBeenCalledTimes(1);
  });

  test('share places the panel: with no head of its own, at the start', () => {
    const link = fakeLink();
    new ImagesControl(link, fakeApi([]), () => null).share('a');
    expect(link.shareImage).toHaveBeenCalledWith('a', START);
  });

  test('share places beside the panels already there, by their own widths', () => {
    const link = fakeLink();
    const existing: ItemMessage = {
      type: 'item',
      itemId: 'p1',
      ...START,
      heldBy: null,
      content: { kind: 'image', imageId: 'x', aspect: 1.5, sharedBy: '上原', width: 1.2 },
    };
    link.panels.apply(existing);
    new ImagesControl(link, fakeApi([]), () => null).share('a');
    const pose = vi.mocked(link.shareImage).mock.calls[0]?.[1] as Pose;
    expect(Math.abs(pose.position[0] - START.position[0])).toBeGreaterThanOrEqual(
      (1.2 + PANEL_WIDTH) / 2,
    );
  });

  test('url fetches a picture once and reuses its object URL', async () => {
    const api = fakeApi([]);
    const image = vi.spyOn(api, 'image');
    const images = new ImagesControl(fakeLink(), api, () => null);
    const first = await images.url('a');
    expect(await images.url('a')).toBe(first);
    expect(image).toHaveBeenCalledTimes(1);
    expect(first.startsWith('blob:')).toBe(true);
  });

  test('after a failed load it waits before asking api again', async () => {
    let now = 0;
    let calls = 0;
    const api: ImagesApi = {
      page: async () => {
        calls++;
        throw new Error('api down');
      },
      image: async () => new Blob(),
    };
    const images = new ImagesControl(fakeLink(), api, () => null, { now: () => now });
    await images.loadMore();
    await images.loadMore();
    expect(calls).toBe(1);
    now += 10_001;
    await images.loadMore();
    expect(calls).toBe(2);
  });

  test('a head or caption (any other room change) leaves the version as it is', () => {
    const link = fakeLink();
    const images = new ImagesControl(link, fakeApi([]), () => null);
    const before = images.version;
    link.changed();
    expect(images.version).toBe(before);
    link.gallery.apply({
      requestId: 'q',
      kind: 'image',
      status: 'pending',
      imageId: 'i',
      reason: null,
    });
    link.changed();
    expect(images.version).toBeGreaterThan(before);
  });

  test('a pending drawing turns failed on screen with only time passing', () => {
    let wall = 1_000;
    const link = fakeLink();
    (link as { gallery: Gallery }).gallery = new Gallery(
      { roomId: 'r1', roomTitle: null },
      () => wall,
    );
    const tasks: { run: () => void; ms: number }[] = [];
    const images = new ImagesControl(link, fakeApi([]), () => null, {
      wall: () => wall,
      schedule: (run, ms) => {
        tasks.push({ run, ms });
        return () => {};
      },
    });
    const heard = vi.fn();
    images.subscribe(heard);
    link.gallery.apply({
      requestId: 'q',
      kind: 'image',
      status: 'pending',
      imageId: 'i',
      reason: null,
    });
    link.changed();
    const task = tasks.at(-1);
    expect(task?.ms).toBeGreaterThanOrEqual(300_000);
    heard.mockClear();
    const before = images.version;
    wall += 300_001;
    task?.run();
    expect(heard).toHaveBeenCalled();
    expect(images.version).toBeGreaterThan(before);
    expect(images.items[0]).toMatchObject({ status: 'error', reason: 'failed' });
  });
});
