import { env } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';
import { PROTOCOL_VERSION, type RoomSummary } from '@moxia/protocol';

const HELLO = JSON.stringify({ type: 'hello', protocol: PROTOCOL_VERSION });
import type { AuthRpc } from '@moxia/protocol/rpc';
import app from '../src/index';
import { issueTicket, verifyTicket } from '../src/tickets';

const allowed = 'https://app.moxia.dev';
const dev = { ...env, ENVIRONMENT: 'development' };
const upgrade = { Upgrade: 'websocket' };
const user = { id: 'u1', name: '上原拓也' };
const now = () => Math.floor(Date.now() / 1000);
/** A well-formed room id that is never created. */
const R1 = crypto.randomUUID();
const R2 = crypto.randomUUID();

// The auth Worker bound in tests has no database or secret, so tests other than /health
// pass a fake AuthService instead.
const fakeAuth: AuthRpc = {
  ping: async () => 'pong',
  sessionUser: async (token) => (token === 'good' ? user : null),
};
const signedIn = { ...env, AUTH: fakeAuth };
const authDown = {
  ...env,
  AUTH: {
    ...fakeAuth,
    sessionUser: async () => {
      throw new Error('unreachable');
    },
  } satisfies AuthRpc,
};

const ticketFor = (roomId: string, issuedAt = now()) =>
  issueTicket(env.TICKET_SECRET, user, roomId, issuedAt);

function postTicket(roomId: string, headers: Record<string, string>, e: object = signedIn) {
  return app.request(`/rooms/${roomId}/ticket`, { method: 'POST', headers }, e);
}

const bearer = { Authorization: 'Bearer good' };

async function createRoom(): Promise<RoomSummary> {
  const res = await app.request('/rooms', { method: 'POST', headers: bearer }, signedIn);
  expect(res.status).toBe(201);
  return ((await res.json()) as { room: RoomSummary }).room;
}

async function listRooms(): Promise<RoomSummary[]> {
  const res = await app.request('/rooms', { headers: bearer }, signedIn);
  expect(res.status).toBe(200);
  return ((await res.json()) as { rooms: RoomSummary[] }).rooms;
}

function patchRoom(id: string, body: string) {
  return app.request(
    `/rooms/${id}`,
    { method: 'PATCH', headers: { ...bearer, 'Content-Type': 'application/json' }, body },
    signedIn,
  );
}

async function connect(roomId: string, headers: Record<string, string> = {}) {
  return app.request(
    `/rooms/${roomId}/connect?ticket=${await ticketFor(roomId)}`,
    { headers: { ...upgrade, ...headers } },
    signedIn,
  );
}

describe('rooms', () => {
  test('api and the bound room share moxia-room', async () => {
    const room = await createRoom();
    const { results } = await env.ROOM_DB.prepare('SELECT id FROM rooms').all<{ id: string }>();
    expect(results.map((r) => r.id)).toContain(room.id);
  });

  test('POST /rooms creates an untitled room', async () => {
    const room = await createRoom();
    expect(room.title).toBeNull();
    expect(room.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(room.createdAt).toBe(room.lastActiveAt);
  });

  test('GET /rooms lists the newest activity first', async () => {
    const older = await createRoom();
    await new Promise((r) => setTimeout(r, 5));
    const newer = await createRoom();
    let ids = (await listRooms()).map((r) => r.id);
    expect(ids.indexOf(newer.id)).toBeLessThan(ids.indexOf(older.id));

    await new Promise((r) => setTimeout(r, 5));
    expect((await connect(older.id)).status).toBe(101);
    ids = (await listRooms()).map((r) => r.id);
    expect(ids.indexOf(older.id)).toBeLessThan(ids.indexOf(newer.id));
  });

  test('rooms active at the same moment list the newer one first', async () => {
    const [a, b] = [crypto.randomUUID(), crypto.randomUUID()];
    const insert =
      'INSERT INTO rooms (id, title, created_by, created_at, last_active_at) VALUES (?, NULL, ?, ?, ?)';
    await env.ROOM_DB.batch([
      env.ROOM_DB.prepare(insert).bind(a, 'u1', 1, 9e15),
      env.ROOM_DB.prepare(insert).bind(b, 'u1', 2, 9e15),
    ]);
    const ids = (await listRooms()).map((r) => r.id);
    expect(ids.slice(0, 2)).toEqual([b, a]);
  });

  test('a browser preflight for PATCH passes from an allowed origin', async () => {
    const res = await app.request(
      `/rooms/${R1}`,
      {
        method: 'OPTIONS',
        headers: {
          Origin: allowed,
          'Access-Control-Request-Method': 'PATCH',
          'Access-Control-Request-Headers': 'authorization, content-type',
        },
      },
      env,
    );
    expect(res.headers.get('access-control-allow-origin')).toBe(allowed);
    expect(res.headers.get('access-control-allow-methods')).toContain('PATCH');
    expect(res.headers.get('access-control-allow-headers')?.toLowerCase()).toContain(
      'content-type',
    );
  });

  test('GET /rooms/:roomId answers one room, so a link can open it', async () => {
    const room = await createRoom();
    const res = await app.request(`/rooms/${room.id}`, { headers: bearer }, signedIn);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { room: RoomSummary }).room).toEqual(room);
  });

  test('GET /rooms/:roomId for an unknown room is 404', async () => {
    const res = await app.request(`/rooms/${crypto.randomUUID()}`, { headers: bearer }, signedIn);
    expect(res.status).toBe(404);
  });

  test('PATCH renames a room with a trimmed title', async () => {
    const room = await createRoom();
    const res = await patchRoom(room.id, JSON.stringify({ title: '  研究室  ' }));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { room: RoomSummary }).room.title).toBe('研究室');
    expect((await listRooms()).find((r) => r.id === room.id)?.title).toBe('研究室');
  });

  test.each([
    ['only spaces', JSON.stringify({ title: ' ' })],
    ['a line break', JSON.stringify({ title: 'a\nb' })],
    ['81 characters', JSON.stringify({ title: 'x'.repeat(81) })],
    ['no title', '{}'],
    ['not JSON', 'not json'],
  ])('PATCH with %s is 400 and changes nothing', async (_, body) => {
    const room = await createRoom();
    expect((await patchRoom(room.id, body)).status).toBe(400);
    expect((await listRooms()).find((r) => r.id === room.id)?.title).toBeNull();
  });

  test('PATCH and a ticket for an unknown room are 404 and write nothing', async () => {
    const id = crypto.randomUUID();
    expect((await patchRoom(id, JSON.stringify({ title: 'x' }))).status).toBe(404);
    expect((await postTicket(id, bearer)).status).toBe(404);
    const row = await env.ROOM_DB.prepare('SELECT id FROM rooms WHERE id = ?').bind(id).first();
    expect(row).toBeNull();
  });

  test.each([['r1'], ['wiring'], [crypto.randomUUID().toUpperCase()]])(
    'room id %j is 400 on GET, PATCH, ticket and connect',
    async (id) => {
      expect((await patchRoom(id, JSON.stringify({ title: 'x' }))).status).toBe(400);
      expect((await app.request(`/rooms/${id}`, { headers: bearer }, signedIn)).status).toBe(400);
      expect((await postTicket(id, bearer)).status).toBe(400);
      const res = await app.request(`/rooms/${id}/connect`, { headers: upgrade }, signedIn);
      expect(res.status).toBe(400);
    },
  );

  test('there is no DELETE', async () => {
    const room = await createRoom();
    const res = await app.request(
      `/rooms/${room.id}`,
      { method: 'DELETE', headers: bearer },
      signedIn,
    );
    expect(res.status).toBe(404);
    expect((await listRooms()).map((r) => r.id)).toContain(room.id);
  });

  test.each([
    ['GET', '/rooms'],
    ['POST', '/rooms'],
    ['GET', `/rooms/${crypto.randomUUID()}`],
    ['PATCH', `/rooms/${crypto.randomUUID()}`],
  ])('%s %s without a bearer token is 401', async (method, path) => {
    const res = await app.request(path, { method }, signedIn);
    expect(res.status).toBe(401);
  });
});

describe('POST /rooms/:roomId/ticket', () => {
  // A browser reads these statuses only with the CORS header: mr-web must tell "sign in
  // again" (401) from "try later" (503).
  test('without a bearer token is 401, readable by the app', async () => {
    const res = await postTicket(R1, { Origin: allowed });
    expect(res.status).toBe(401);
    expect(res.headers.get('access-control-allow-origin')).toBe(allowed);
  });

  test('with a token that is not a session is 401', async () => {
    expect((await postTicket(R1, { Authorization: 'Bearer bad' })).status).toBe(401);
  });

  test('is 503 when auth cannot be reached, readable by the app', async () => {
    const res = await postTicket(R1, { Authorization: 'Bearer good', Origin: allowed }, authDown);
    expect(res.status).toBe(503);
    expect(res.headers.get('access-control-allow-origin')).toBe(allowed);
  });

  test('rejects a bad room id with 400', async () => {
    expect((await postTicket('bad%20id', { Authorization: 'Bearer good' })).status).toBe(400);
  });

  test('gives a signed-in user a ticket for that room', async () => {
    const { id } = await createRoom();
    const res = await postTicket(id, { Authorization: 'Bearer good' });
    expect(res.status).toBe(200);
    const { ticket } = (await res.json()) as { ticket: string };
    expect(await verifyTicket(env.TICKET_SECRET, ticket, id, now())).toMatchObject({
      userId: 'u1',
      name: '上原拓也',
      roomId: id,
    });
  });

  test('passes a browser preflight with Authorization from an allowed origin', async () => {
    const res = await app.request(
      `/rooms/${R1}/ticket`,
      {
        method: 'OPTIONS',
        headers: {
          Origin: allowed,
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'authorization',
        },
      },
      env,
    );
    expect(res.headers.get('access-control-allow-origin')).toBe(allowed);
    expect(res.headers.get('access-control-allow-headers')?.toLowerCase()).toContain(
      'authorization',
    );
  });
});

describe('GET /health', () => {
  test('in production reports only api and wakes nothing', async () => {
    const res = await app.request('/health', {}, env);
    expect(await res.json()).toEqual({ service: 'api', ok: true });
  });

  test('in development reports every binding as reachable', async () => {
    const res = await app.request('/health', {}, dev);
    expect(await res.json()).toEqual({
      service: 'api',
      ok: true,
      auth: true,
      room: true,
      agent: true,
      roundTrip: true,
    });
  });
});

describe('GET /rooms/:roomId/connect', () => {
  test.each([['bad%20id'], ['x'.repeat(65)]])('rejects room id %j with 400', async (id) => {
    const res = await app.request(`/rooms/${id}/connect`, { headers: upgrade }, env);
    expect(res.status).toBe(400);
  });

  test('without an upgrade is 426', async () => {
    const res = await app.request(`/rooms/${R1}/connect`, {}, env);
    expect(res.status).toBe(426);
  });

  test('from an unlisted origin is 403', async () => {
    const res = await app.request(
      `/rooms/${R1}/connect`,
      { headers: { ...upgrade, Origin: 'https://evil.example' } },
      env,
    );
    expect(res.status).toBe(403);
  });

  test.each([
    ['no ticket', async () => ''],
    ['a ticket for another room', async () => `?ticket=${await ticketFor(R2)}`],
    ['an expired ticket', async () => `?ticket=${await ticketFor(R1, now() - 61)}`],
    ['a malformed ticket', async () => '?ticket=garbage'],
  ])('with %s is 401', async (_, query) => {
    const res = await app.request(
      `/rooms/${R1}/connect${await query()}`,
      { headers: upgrade },
      env,
    );
    expect(res.status).toBe(401);
  });

  test('without an Origin header is accepted with a ticket', async () => {
    const { id } = await createRoom();
    expect((await connect(id)).status).toBe(101);
  });

  test('from an allowed origin reaches the room, which answers hello with welcome', async () => {
    const { id } = await createRoom();
    const res = await connect(id, { Origin: allowed });
    const ws = res.webSocket;
    if (!ws) throw new Error('no WebSocket in the response');
    ws.accept();
    const reply = new Promise<string>((done) =>
      ws.addEventListener('message', (e) => done(String(e.data)), { once: true }),
    );
    ws.send(HELLO);
    expect(JSON.parse(await reply)).toEqual({
      type: 'welcome',
      protocol: PROTOCOL_VERSION,
      roomId: id,
      connectionId: expect.any(String),
    });
  });
});

test('CORS allows a listed origin on HTTP routes', async () => {
  const res = await app.request(
    '/health',
    { method: 'OPTIONS', headers: { Origin: allowed, 'Access-Control-Request-Method': 'GET' } },
    env,
  );
  expect(res.headers.get('access-control-allow-origin')).toBe(allowed);
});
