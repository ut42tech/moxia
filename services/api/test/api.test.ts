import { env } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';
import app from '../src/index';

const allowed = 'https://moxia.ut42tech.com';
const dev = { ...env, ENVIRONMENT: 'development' };
const upgrade = { Upgrade: 'websocket' };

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

  test('without an Origin header is accepted', async () => {
    const res = await app.request('/rooms/r1/connect', { headers: upgrade }, env);
    expect(res.status).toBe(101);
  });

  test('from an allowed origin reaches the room, which answers hello with welcome', async () => {
    const res = await app.request(
      '/rooms/r1/connect',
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
