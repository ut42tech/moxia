import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { accessToken, beginSignIn, completeSignIn, signOut } from './session';

const AUTH = 'https://auth.test';
const RESOURCE = 'https://console.test/api/operator';
const ORIGIN = 'https://console.test';

let assign: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubEnv('VITE_AUTH_ORIGIN', AUTH);
  vi.stubEnv('VITE_OPERATOR_RESOURCE', RESOURCE);
  sessionStorage.clear();
  localStorage.clear();
  assign = vi.fn();
  vi.stubGlobal('location', { origin: ORIGIN, assign });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function begin(returnTo?: string) {
  await beginSignIn(returnTo);
  return new URL(String(assign.mock.calls[0]?.[0]));
}

function tokenResponse(body: object = { access_token: 'jwt.token', expires_in: 3600 }) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));
}

describe('beginSignIn', () => {
  it('redirects to authorize with PKCE S256 and the resource', async () => {
    const url = await begin('/rooms');
    expect(url.origin + url.pathname).toBe(`${AUTH}/api/auth/oauth2/authorize`);
    const p = url.searchParams;
    expect(p.get('response_type')).toBe('code');
    expect(p.get('client_id')).toBe('console');
    expect(p.get('redirect_uri')).toBe(`${ORIGIN}/callback`);
    expect(p.get('code_challenge_method')).toBe('S256');
    expect(p.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(p.get('resource')).toBe(RESOURCE);
    expect(p.get('state')).toBeTruthy();
    expect(p.get('scope') ?? '').not.toContain('offline_access');
  });

  it('asks for the passkey every time, even with a session left on the auth host', async () => {
    expect((await begin()).searchParams.get('prompt')).toBe('login');
  });

  it('keeps the verifier out of the URL and writes nothing to localStorage', async () => {
    const url = await begin();
    expect(url.searchParams.has('code_verifier')).toBe(false);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBeGreaterThan(0);
  });
});

describe('completeSignIn', () => {
  it('refuses a wrong state', async () => {
    await begin();
    const fetchMock = tokenResponse();
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      completeSignIn(new URL(`${ORIGIN}/callback?code=c&state=wrong`)),
    ).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(accessToken()).toBeNull();
  });

  it('refuses an error response', async () => {
    const url = await begin();
    const state = url.searchParams.get('state');
    await expect(
      completeSignIn(new URL(`${ORIGIN}/callback?error=access_denied&state=${state}`)),
    ).rejects.toThrow();
  });

  it('exchanges the code, stores the token and returns returnTo', async () => {
    const url = await begin('/rooms');
    const state = url.searchParams.get('state');
    const fetchMock = tokenResponse();
    vi.stubGlobal('fetch', fetchMock);

    const result = await completeSignIn(new URL(`${ORIGIN}/callback?code=abc&state=${state}`));

    expect(result).toEqual({ returnTo: '/rooms' });
    const [endpoint, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(endpoint).toBe(`${AUTH}/api/auth/oauth2/token`);
    expect(init.method).toBe('POST');
    const body = new URLSearchParams(init.body as string);
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code')).toBe('abc');
    expect(body.get('client_id')).toBe('console');
    expect(body.get('redirect_uri')).toBe(`${ORIGIN}/callback`);
    expect(body.get('resource')).toBe(RESOURCE);
    expect(body.get('code_verifier')).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    expect(accessToken()).toBe('jwt.token');
    expect(localStorage.length).toBe(0);
  });

  it('cannot replay the same state', async () => {
    const url = await begin();
    const state = url.searchParams.get('state');
    vi.stubGlobal('fetch', tokenResponse());
    const cb = new URL(`${ORIGIN}/callback?code=abc&state=${state}`);
    await completeSignIn(cb);
    await expect(completeSignIn(cb)).rejects.toThrow();
  });

  it('fails when the token endpoint refuses', async () => {
    const url = await begin();
    const state = url.searchParams.get('state');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 400 })),
    );
    await expect(
      completeSignIn(new URL(`${ORIGIN}/callback?code=abc&state=${state}`)),
    ).rejects.toThrow();
    expect(accessToken()).toBeNull();
  });
});

describe('returnTo', () => {
  it.each([
    '//evil.test/x',
    '/\\evil.test',
    '/\t/evil.test',
    '/\n\\evil.test',
    'https://evil.test',
    'rooms',
  ])('falls back to / for %s', async (bad) => {
    const url = await begin(bad);
    vi.stubGlobal('fetch', tokenResponse());
    const result = await completeSignIn(
      new URL(`${ORIGIN}/callback?code=abc&state=${url.searchParams.get('state')}`),
    );
    expect(result).toEqual({ returnTo: '/' });
  });
});

describe('accessToken', () => {
  it('treats a malformed stored entry as signed out', () => {
    sessionStorage.setItem('console.token', '{"token":1}');
    expect(accessToken()).toBeNull();
    sessionStorage.setItem('console.token', 'not json');
    expect(accessToken()).toBeNull();
  });

  it('treats a token within 30 s of expiry as expired', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T00:00:00Z'));
    const url = await begin();
    vi.stubGlobal('fetch', tokenResponse());
    await completeSignIn(
      new URL(`${ORIGIN}/callback?code=abc&state=${url.searchParams.get('state')}`),
    );
    vi.setSystemTime(new Date('2026-12-08T00:59:29Z'));
    expect(accessToken()).toBe('jwt.token');
    vi.setSystemTime(new Date('2026-12-08T00:59:31Z'));
    expect(accessToken()).toBeNull();
  });

  it('is null when there is no token, and after expiry', async () => {
    expect(accessToken()).toBeNull();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T00:00:00Z'));
    const url = await begin();
    vi.stubGlobal('fetch', tokenResponse());
    await completeSignIn(
      new URL(`${ORIGIN}/callback?code=abc&state=${url.searchParams.get('state')}`),
    );
    expect(accessToken()).toBe('jwt.token');
    vi.setSystemTime(new Date('2026-12-08T01:00:01Z'));
    expect(accessToken()).toBeNull();
  });
});

describe('signOut', () => {
  it('revokes the token and clears sessionStorage', async () => {
    const url = await begin();
    vi.stubGlobal('fetch', tokenResponse());
    await completeSignIn(
      new URL(`${ORIGIN}/callback?code=abc&state=${url.searchParams.get('state')}`),
    );
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await signOut();

    const [endpoint, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(endpoint).toBe(`${AUTH}/api/auth/oauth2/revoke`);
    expect(init.method).toBe('POST');
    const body = new URLSearchParams(init.body as string);
    expect(body.get('token')).toBe('jwt.token');
    expect(body.get('client_id')).toBe('console');
    expect(sessionStorage.length).toBe(0);
    expect(accessToken()).toBeNull();
  });

  it('clears storage even when revoke fails', async () => {
    const url = await begin();
    vi.stubGlobal('fetch', tokenResponse());
    await completeSignIn(
      new URL(`${ORIGIN}/callback?code=abc&state=${url.searchParams.get('state')}`),
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new Error('offline'))),
    );
    await signOut();
    expect(accessToken()).toBeNull();
  });
});
