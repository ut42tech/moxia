import { expect, test } from 'vite-plus/test';
import { fetchGallery, fetchImage } from './images-api';

type Seen = { url: string; init: RequestInit };

function fakeFetch(res: () => Response, seen: Seen[] = []): typeof fetch {
  return async (input, init = {}) => {
    seen.push({ url: input instanceof Request ? input.url : input.toString(), init });
    return res();
  };
}

const page = {
  images: [
    {
      id: 'i1',
      roomId: 'r1',
      roomTitle: null,
      status: 'done',
      reason: null,
      prompt: '森',
      aspect: 1.5,
      requestedAt: 5,
    },
  ],
  next: 5,
};

test('fetchGallery asks api with the bearer token, no cookies, and the before cursor', async () => {
  const seen: Seen[] = [];
  const got = await fetchGallery(
    'https://api.test',
    'secret-token',
    7,
    fakeFetch(() => Response.json(page), seen),
  );
  expect(got).toEqual(page);
  expect(seen[0]?.url).toBe('https://api.test/me/images?before=7');
  expect(seen[0]?.init.credentials).toBe('omit');
  expect(new Headers(seen[0]?.init.headers).get('Authorization')).toBe('Bearer secret-token');
  await fetchGallery(
    'https://api.test',
    't',
    null,
    fakeFetch(() => Response.json(page), seen),
  );
  expect(seen[1]?.url).toBe('https://api.test/me/images');
});

test('a malformed gallery or a refusal throws without the token', async () => {
  await expect(
    fetchGallery(
      'https://api.test',
      'secret-token',
      null,
      fakeFetch(() => Response.json({})),
    ),
  ).rejects.toThrow();
  const refused = fetchGallery(
    'https://api.test',
    'secret-token',
    null,
    fakeFetch(() => new Response('no', { status: 401 })),
  );
  await expect(refused).rejects.toThrow('gallery refused: 401');
  await expect(refused).rejects.not.toThrow(/secret-token/);
});

test('fetchImage returns the picture as a blob', async () => {
  const seen: Seen[] = [];
  const blob = await fetchImage(
    'https://api.test',
    'secret-token',
    'abc',
    fakeFetch(
      () => new Response(new Uint8Array([1, 2]), { headers: { 'Content-Type': 'image/png' } }),
      seen,
    ),
  );
  expect(seen[0]?.url).toBe('https://api.test/images/abc');
  expect(blob.type).toBe('image/png');
  expect(blob.size).toBe(2);
  await expect(
    fetchImage(
      'https://api.test',
      't',
      'x',
      fakeFetch(() => new Response('', { status: 404 })),
    ),
  ).rejects.toThrow('picture refused: 404');
});
