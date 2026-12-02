import { expect, test } from 'vite-plus/test';
import { fetchRoomTicket } from './room-ticket';

type Seen = { url: string; init: RequestInit };

function fakeFetch(res: () => Response, seen: Seen[] = []): typeof fetch {
  return async (input, init = {}) => {
    seen.push({ url: input instanceof Request ? input.url : input.toString(), init });
    return res();
  };
}

test('asks api for a ticket with the bearer token and no cookies', async () => {
  const seen: Seen[] = [];
  const ticket = await fetchRoomTicket(
    'https://api.test',
    'secret-token',
    'wiring',
    fakeFetch(() => Response.json({ ticket: 'abc.def' }), seen),
  );
  expect(ticket).toBe('abc.def');
  expect(seen).toHaveLength(1);
  expect(seen[0].url).toBe('https://api.test/rooms/wiring/ticket');
  expect(seen[0].init.method).toBe('POST');
  expect(seen[0].init.credentials).toBe('omit');
  expect(new Headers(seen[0].init.headers).get('Authorization')).toBe('Bearer secret-token');
});

test('a refused ticket throws with the status and never the token', async () => {
  const refused = fetchRoomTicket(
    'https://api.test',
    'secret-token',
    'wiring',
    fakeFetch(() => new Response('sign-in required', { status: 401 })),
  );
  await expect(refused).rejects.toThrow('ticket refused: 401');
  await expect(refused).rejects.not.toThrow(/secret-token/);
});
