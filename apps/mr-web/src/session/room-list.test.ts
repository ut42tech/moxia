import { expect, test } from 'vite-plus/test';
import { fetchRooms } from './room-list';

type Seen = { url: string; init: RequestInit };

function fakeFetch(res: () => Response, seen: Seen[] = []): typeof fetch {
  return async (input, init = {}) => {
    seen.push({ url: input instanceof Request ? input.url : input.toString(), init });
    return res();
  };
}

const room = { id: 'a', title: null, createdAt: 1, lastActiveAt: 2 };

test('lists rooms from api with the bearer token and no cookies', async () => {
  const seen: Seen[] = [];
  const rooms = await fetchRooms(
    'https://api.test',
    'secret-token',
    fakeFetch(() => Response.json({ rooms: [room] }), seen),
  );
  expect(rooms).toEqual([room]);
  expect(seen[0].url).toBe('https://api.test/rooms');
  expect(seen[0].init.method ?? 'GET').toBe('GET');
  expect(seen[0].init.credentials).toBe('omit');
  expect(new Headers(seen[0].init.headers).get('Authorization')).toBe('Bearer secret-token');
});

test('a refused list throws with the status and never the token', async () => {
  const refused = fetchRooms(
    'https://api.test',
    'secret-token',
    fakeFetch(() => new Response('sign-in required', { status: 401 })),
  );
  await expect(refused).rejects.toThrow('room list refused: 401');
  await expect(refused).rejects.not.toThrow(/secret-token/);
});
