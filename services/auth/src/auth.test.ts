import { env, exports } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';
import { authSettings } from './auth';

const host = 'https://moxia-auth.ut42tech.com';
const app = 'https://moxia.ut42tech.com';
const post = (path: string, body: unknown, origin = app) =>
  exports.default.fetch(`${host}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify(body),
  });

describe('Better Auth in the auth Worker', () => {
  test('production settings (tests run in production mode)', () => {
    expect(authSettings(env)).toMatchObject({
      baseURL: 'https://moxia-auth.ut42tech.com',
      rpID: 'moxia-auth.ut42tech.com',
      trustedOrigins: ['https://moxia.ut42tech.com'],
    });
  });

  test('email sign-up is refused and creates no user', async () => {
    const res = await post('/api/auth/sign-up/email', {
      email: 'a@example.com',
      password: 'correct horse battery staple',
      name: 'A',
    });
    expect(res.ok).toBe(false);
    const row = await env.DB.prepare('SELECT count(*) AS count FROM user').first<{
      count: number;
    }>();
    expect(row?.count).toBe(0);
  });

  test('email sign-in is refused', async () => {
    const res = await post('/api/auth/sign-in/email', { email: 'a@example.com', password: 'x' });
    expect(res.ok).toBe(false);
  });

  test('get-session without a token is no session', async () => {
    const res = await exports.default.fetch(`${host}/api/auth/get-session`);
    expect(res.status).toBe(200);
    expect(await res.json()).toBeNull();
  });

  test('get-session with a garbage bearer token is no session', async () => {
    const res = await exports.default.fetch(`${host}/api/auth/get-session`, {
      headers: { Authorization: 'Bearer not-a-token' },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toBeNull();
  });

  test('a device code is issued to mr-web only', async () => {
    const ok = await post('/api/auth/device/code', { client_id: 'mr-web' });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({
      device_code: expect.any(String),
      user_code: expect.any(String),
      verification_uri: 'https://moxia-auth.ut42tech.com/device',
    });
    const other = await post('/api/auth/device/code', { client_id: 'someone-else' });
    expect(other.ok).toBe(false);
  });

  test('CORS preflight on /api/auth allows listed origins only', async () => {
    const preflight = (origin: string) =>
      exports.default.fetch(`${host}/api/auth/device/code`, {
        method: 'OPTIONS',
        headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' },
      });
    expect((await preflight(app)).headers.get('access-control-allow-origin')).toBe(app);
    expect(
      (await preflight('https://evil.example')).headers.get('access-control-allow-origin'),
    ).toBeNull();
  });

  test('unknown paths under /api/auth are 404', async () => {
    const res = await exports.default.fetch(`${host}/api/auth/nope`);
    expect(res.status).toBe(404);
  });
});
