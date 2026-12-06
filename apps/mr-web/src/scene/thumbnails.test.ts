import { describe, expect, test, vi } from 'vite-plus/test';
import { Texture } from 'three';
import { Thumbnails } from './thumbnails';

describe('Thumbnails (spec 0011)', () => {
  test('null until the picture is loaded, then its texture; one load per picture', async () => {
    const load = vi.fn(async (_url: string) => new Texture());
    const changed = vi.fn();
    const thumbs = new Thumbnails(async (id) => `blob:${id}`, load, changed);
    expect(thumbs.get('a')).toBeNull();
    expect(thumbs.get('a')).toBeNull();
    await vi.waitFor(() => expect(thumbs.get('a')).toBeInstanceOf(Texture));
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith('blob:a');
    expect(changed).toHaveBeenCalled();
  });

  test('a failed load is tried again later', async () => {
    let fail = true;
    const load = vi.fn(async () => {
      if (fail) throw new Error('no');
      return new Texture();
    });
    const thumbs = new Thumbnails(
      async (id) => id,
      load,
      () => {},
    );
    thumbs.get('a');
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    fail = false;
    thumbs.get('a');
    await vi.waitFor(() => expect(thumbs.get('a')).toBeInstanceOf(Texture));
  });

  test('dispose frees every texture', async () => {
    const texture = new Texture();
    const dispose = vi.spyOn(texture, 'dispose');
    const thumbs = new Thumbnails(
      async (id) => id,
      async () => texture,
      () => {},
    );
    thumbs.get('a');
    await vi.waitFor(() => expect(thumbs.get('a')).toBe(texture));
    thumbs.dispose();
    expect(dispose).toHaveBeenCalled();
  });
});
