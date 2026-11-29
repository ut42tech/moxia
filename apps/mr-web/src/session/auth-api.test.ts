import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { betterAuthApi } from './auth-api';

type Seen = { path: string; init: RequestInit };
const seen: Seen[] = [];

/** A stub of auth; `reply` answers by path. */
function api(reply: (path: string) => Response | Promise<Response>) {
  return betterAuthApi('https://auth.test', async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const path = url.pathname.replace('/api/auth', '');
    seen.push({ path, init });
    return reply(path);
  });
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const oauthError = (error: string) => json({ error, error_description: error }, 400);
const bodyOf = (s: Seen | undefined) =>
  (typeof s?.init.body === 'string' ? JSON.parse(s.init.body) : undefined) as Record<
    string,
    unknown
  >;
const header = (s: Seen | undefined, name: string) => new Headers(s?.init.headers).get(name);

afterEach(() => {
  seen.length = 0;
  vi.useRealTimers();
});

describe('betterAuthApi', () => {
  test('requestCode posts the mr-web client id and maps the response', async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const code = await api(() =>
      json({
        device_code: 'dc',
        user_code: 'ABCDEFGH',
        verification_uri: 'https://auth.test/device',
        verification_uri_complete: 'https://auth.test/device?user_code=ABCDEFGH',
        expires_in: 1800,
        interval: 5,
      }),
    ).requestCode();
    expect(seen[0]?.path).toBe('/device/code');
    expect(bodyOf(seen[0])).toEqual({ client_id: 'mr-web' });
    expect(code).toEqual({
      deviceCode: 'dc',
      userCode: 'ABCDEFGH',
      verificationUri: 'https://auth.test/device',
      expiresAt: 1_000_000 + 1_800_000,
      intervalMs: 5000,
    });
  });

  test('pollToken maps each error code', async () => {
    const cases = [
      ['authorization_pending', { kind: 'pending' }],
      ['slow_down', { kind: 'slow-down' }],
      ['access_denied', { kind: 'denied' }],
      ['expired_token', { kind: 'expired' }],
      ['invalid_grant', { kind: 'expired' }],
    ] as const;
    for (const [error, expected] of cases) {
      expect(await api(() => oauthError(error)).pollToken('dc')).toEqual(expected);
    }
    expect(bodyOf(seen[0])).toEqual({
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      device_code: 'dc',
      client_id: 'mr-web',
    });
  });

  test('pollToken returns the access token', async () => {
    const result = await api(() =>
      json({ access_token: 'tok', token_type: 'Bearer', expires_in: 100, scope: '' }),
    ).pollToken('dc');
    expect(result).toEqual({ kind: 'token', token: 'tok' });
  });

  test('pollToken throws on other errors', async () => {
    await expect(api(() => oauthError('invalid_client')).pollToken('dc')).rejects.toThrow();
    await expect(api(() => json({}, 503)).pollToken('dc')).rejects.toThrow();
  });

  test('getUser sends the bearer token and keeps only id and name', async () => {
    const user = await api(() =>
      json({
        session: { id: 's', token: 'tok' },
        user: { id: 'u', name: 'A', email: 'a@example.com', emailVerified: false },
      }),
    ).getUser('tok');
    expect(user).toEqual({ id: 'u', name: 'A' });
    expect(seen[0]?.path).toBe('/get-session');
    expect(header(seen[0], 'authorization')).toBe('Bearer tok');
  });

  test('getUser returns null for a null session', async () => {
    expect(await api(() => json(null)).getUser('tok')).toBeNull();
  });

  test('getUser throws on 503 and on a network error, without the token', async () => {
    await expect(api(() => json({}, 503)).getUser('secret-token')).rejects.toThrow(/503/);
    const offline = api(() => Promise.reject(new TypeError('Failed to fetch')));
    const error = await offline.getUser('secret-token').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(String(error)).not.toContain('secret-token');
  });

  test('every request omits credentials', async () => {
    const auth = api(() => json(null));
    await auth.getUser('tok');
    await auth.signOut('tok');
    await auth.requestCode().catch(() => {});
    expect(seen.length).toBe(3);
    for (const s of seen) expect(s.init.credentials).toBe('omit');
  });

  test('signOut posts with the bearer token', async () => {
    await api(() => json({ success: true })).signOut('tok');
    expect(seen[0]?.path).toBe('/sign-out');
    expect(seen[0]?.init.method).toBe('POST');
    expect(header(seen[0], 'authorization')).toBe('Bearer tok');
  });

  test('signOut throws when auth refuses', async () => {
    await expect(api(() => json({}, 500)).signOut('tok')).rejects.toThrow();
  });
});
