import { expect, test } from 'vite-plus/test';
import { createRoom, fetchRoom, fetchRooms, renameRoom } from './room-list';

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

test('creates a room with POST and returns it', async () => {
  const seen: Seen[] = [];
  const created = await createRoom(
    'https://api.test',
    'secret-token',
    fakeFetch(() => Response.json({ room }, { status: 201 }), seen),
  );
  expect(created).toEqual(room);
  expect(seen[0].url).toBe('https://api.test/rooms');
  expect(seen[0].init.method).toBe('POST');
  expect(seen[0].init.credentials).toBe('omit');
  expect(new Headers(seen[0].init.headers).get('Authorization')).toBe('Bearer secret-token');
});

test('renames a room with PATCH and a JSON title', async () => {
  const seen: Seen[] = [];
  const renamed = await renameRoom(
    'https://api.test',
    'secret-token',
    'a',
    '研究室',
    fakeFetch(() => Response.json({ room: { ...room, title: '研究室' } }), seen),
  );
  expect(renamed.title).toBe('研究室');
  expect(seen[0].url).toBe('https://api.test/rooms/a');
  expect(seen[0].init.method).toBe('PATCH');
  expect(new Headers(seen[0].init.headers).get('Content-Type')).toBe('application/json');
  expect(JSON.parse(String(seen[0].init.body))).toEqual({ title: '研究室' });
});

test.each([
  [
    'create',
    () =>
      createRoom(
        'https://api.test',
        'secret-token',
        fakeFetch(() => new Response('', { status: 503 })),
      ),
  ],
  [
    'rename',
    () =>
      renameRoom(
        'https://api.test',
        'secret-token',
        'a',
        'x',
        fakeFetch(() => new Response('', { status: 404 })),
      ),
  ],
])('a refused %s throws with the status and never the token', async (_, call) => {
  const refused = call();
  await expect(refused).rejects.toThrow(/refused: (503|404)/);
  await expect(refused).rejects.not.toThrow(/secret-token/);
});

test('fetches one room by id, and null for one that does not exist', async () => {
  const seen: Seen[] = [];
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const found = await fetchRoom(
    'https://api.test',
    'secret-token',
    id,
    fakeFetch(() => Response.json({ room }), seen),
  );
  expect(found).toEqual(room);
  expect(seen[0].url).toBe(`https://api.test/rooms/${id}`);
  expect(new Headers(seen[0].init.headers).get('Authorization')).toBe('Bearer secret-token');
  const missing = await fetchRoom(
    'https://api.test',
    'secret-token',
    id,
    fakeFetch(() => new Response('no such room', { status: 404 })),
  );
  expect(missing).toBeNull();
});

test('another refusal of one room throws with the status', async () => {
  const refused = fetchRoom(
    'https://api.test',
    'secret-token',
    'x',
    fakeFetch(() => new Response('sign-in required', { status: 401 })),
  );
  await expect(refused).rejects.toThrow('room refused: 401');
});
