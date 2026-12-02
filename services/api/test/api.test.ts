import { env } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';
import type { AuthRpc } from '@moxia/protocol/rpc';
import app from '../src/index';
import { issueTicket, verifyTicket } from '../src/tickets';

const allowed = 'https://moxia.ut42tech.com';
const dev = { ...env, ENVIRONMENT: 'development' };
const upgrade = { Upgrade: 'websocket' };
const user = { id: 'u1', name: '上原拓也' };
const now = () => Math.floor(Date.now() / 1000);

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

describe('POST /rooms/:roomId/ticket', () => {
  // A browser reads these statuses only with the CORS header: mr-web must tell "sign in
  // again" (401) from "try later" (503).
  test('without a bearer token is 401, readable by the app', async () => {
    const res = await postTicket('r1', { Origin: allowed });
    expect(res.status).toBe(401);
    expect(res.headers.get('access-control-allow-origin')).toBe(allowed);
  });

  test('with a token that is not a session is 401', async () => {
    expect((await postTicket('r1', { Authorization: 'Bearer bad' })).status).toBe(401);
  });

  test('is 503 when auth cannot be reached, readable by the app', async () => {
    const res = await postTicket('r1', { Authorization: 'Bearer good', Origin: allowed }, authDown);
    expect(res.status).toBe(503);
    expect(res.headers.get('access-control-allow-origin')).toBe(allowed);
  });

  test('rejects a bad room id with 400', async () => {
    expect((await postTicket('bad%20id', { Authorization: 'Bearer good' })).status).toBe(400);
  });

  test('gives a signed-in user a ticket for that room', async () => {
    const res = await postTicket('r1', { Authorization: 'Bearer good' });
    expect(res.status).toBe(200);
    const { ticket } = (await res.json()) as { ticket: string };
    expect(await verifyTicket(env.TICKET_SECRET, ticket, 'r1', now())).toMatchObject({
      userId: 'u1',
      name: '上原拓也',
      roomId: 'r1',
    });
  });

  test('passes a browser preflight with Authorization from an allowed origin', async () => {
    const res = await app.request(
      '/rooms/r1/ticket',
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
    const res = await app.request('/rooms/r1/connect', {}, env);
    expect(res.status).toBe(426);
  });

  test('from an unlisted origin is 403', async () => {
    const res = await app.request(
      '/rooms/r1/connect',
      { headers: { ...upgrade, Origin: 'https://evil.example' } },
      env,
    );
    expect(res.status).toBe(403);
  });

  test.each([
    ['no ticket', async () => ''],
    ['a ticket for another room', async () => `?ticket=${await ticketFor('r2')}`],
    ['an expired ticket', async () => `?ticket=${await ticketFor('r1', now() - 61)}`],
    ['a malformed ticket', async () => '?ticket=garbage'],
  ])('with %s is 401', async (_, query) => {
    const res = await app.request(`/rooms/r1/connect${await query()}`, { headers: upgrade }, env);
    expect(res.status).toBe(401);
  });

  test('without an Origin header is accepted with a ticket', async () => {
    const res = await app.request(
      `/rooms/r1/connect?ticket=${await ticketFor('r1')}`,
      { headers: upgrade },
      env,
    );
    expect(res.status).toBe(101);
  });

  test('from an allowed origin reaches the room, which answers hello with welcome', async () => {
    const res = await app.request(
      `/rooms/r1/connect?ticket=${await ticketFor('r1')}`,
      { headers: { ...upgrade, Origin: allowed } },
      env,
    );
    const ws = res.webSocket;
    if (!ws) throw new Error('no WebSocket in the response');
    ws.accept();
    const reply = new Promise<string>((done) =>
      ws.addEventListener('message', (e) => done(String(e.data)), { once: true }),
    );
    ws.send('{"type":"hello","protocol":1}');
    expect(JSON.parse(await reply)).toEqual({ type: 'welcome', protocol: 1, roomId: 'r1' });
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
