import { env, exports } from 'cloudflare:workers';
import { beforeAll, describe, expect, test } from 'vite-plus/test';
import { createAuth } from './auth';
import { CONSOLE_CLIENT_ID } from './auth-options';
import {
  AUTHORIZING_SESSION_SECONDS,
  limitAuthorizingSession,
  sessionIdOf,
  type HookContext,
} from './authorizing-session';
import { ensureConsoleClient } from './console-client';
import { createSession, createUser } from './test-tokens';

const encode = (value: unknown) => btoa(JSON.stringify(value)).replace(/=+$/, '');
const accessToken = (payload: unknown) => `${encode({ alg: 'EdDSA' })}.${encode(payload)}.sig`;

function hookContext(path: string, body: unknown, context: Partial<HookContext['context']>) {
  const calls: unknown[] = [];
  const errors: unknown[] = [];
  const ctx: HookContext = {
    path,
    body,
    context: {
      adapter: {
        update: async (args) => void calls.push({ update: args }),
        delete: async (args) => void calls.push({ delete: args }),
      },
      logger: { error: (message) => void errors.push(message) },
      ...context,
    },
  };
  return { ctx, calls, errors };
}

describe('sessionIdOf', () => {
  test('reads sid from the access token', () => {
    expect(sessionIdOf({ access_token: accessToken({ sid: 's1' }) })).toBe('s1');
  });

  test("falls back to the id token's sid when the access token is opaque", () => {
    expect(sessionIdOf({ access_token: 'opaque', id_token: accessToken({ sid: 's2' }) })).toBe(
      's2',
    );
  });

  test.each([
    ['no token', {}],
    ['an error', new Error('x')],
    ['a token without sid', { access_token: accessToken({ sub: 'u' }) }],
    ['a token that is not a JWT', { access_token: 'opaque' }],
  ])('is null for %s', (_name, returned) => {
    expect(sessionIdOf(returned)).toBeNull();
  });
});

describe('limitAuthorizingSession', () => {
  const now = new Date('2026-12-08T00:00:00Z');

  test('a sign-in that continues an authorization lasts as long as the code', async () => {
    const { ctx, calls } = hookContext(
      '/passkey/verify-authentication',
      { response: {}, oauth_query: 'client_id=console&sig=x' },
      { newSession: { session: { id: 's1' } } },
    );
    await limitAuthorizingSession(ctx, now);
    expect(calls).toEqual([
      {
        update: {
          model: 'session',
          where: [{ field: 'id', value: 's1' }],
          update: { expiresAt: new Date(now.getTime() + AUTHORIZING_SESSION_SECONDS * 1000) },
        },
      },
    ]);
  });

  test('an ordinary sign-in (/device) keeps its session', async () => {
    const { ctx, calls } = hookContext(
      '/passkey/verify-authentication',
      { response: {} },
      { newSession: { session: { id: 's1' } } },
    );
    await limitAuthorizingSession(ctx, now);
    expect(calls).toEqual([]);
  });

  test("the code's exchange ends the session the token was issued for", async () => {
    const { ctx, calls } = hookContext(
      '/oauth2/token',
      { grant_type: 'authorization_code', code: 'c' },
      { returned: { access_token: accessToken({ sid: 's1' }) } },
    );
    await limitAuthorizingSession(ctx, now);
    expect(calls).toEqual([
      { delete: { model: 'session', where: [{ field: 'id', value: 's1' }] } },
    ]);
  });

  test('a refused exchange ends nothing', async () => {
    const { ctx, calls } = hookContext(
      '/oauth2/token',
      { grant_type: 'authorization_code', code: 'c' },
      { returned: new Error('invalid_grant') },
    );
    await limitAuthorizingSession(ctx, now);
    expect(calls).toEqual([]);
  });

  test('a failed delete is logged, and the tokens still go out', async () => {
    const { ctx, errors } = hookContext(
      '/oauth2/token',
      { grant_type: 'authorization_code' },
      { returned: { access_token: accessToken({ sid: 's1' }) } },
    );
    ctx.context.adapter.delete = async () => {
      throw new Error('D1 down');
    };
    await expect(limitAuthorizingSession(ctx, now)).resolves.toBeUndefined();
    expect(errors).toEqual(['could not end the authorizing session']);
  });
});

describe('an abandoned console sign-in, over HTTP', () => {
  const host = 'https://auth.moxia.dev';

  beforeAll(async () => {
    await ensureConsoleClient(createAuth(env), {
      consoleOrigin: env.CONSOLE_ORIGIN,
      operatorResource: env.OPERATOR_RESOURCE,
    });
  });

  /** A session as /sign-in leaves it when the console never exchanges the code. */
  async function abandonedSession() {
    const userId = await createUser('user');
    const { token, cookie } = await createSession(userId);
    const ctx = await createAuth(env).$context;
    const expiresAt = new Date(Date.now() + AUTHORIZING_SESSION_SECONDS * 1000);
    await ctx.internalAdapter.updateSession(token, { expiresAt });
    return { token, cookie, expiresAt };
  }

  async function expiresAtOf(token: string): Promise<Date> {
    const ctx = await createAuth(env).$context;
    const found = await ctx.internalAdapter.findSession(token);
    if (!found) throw new Error('no session');
    return new Date(found.session.expiresAt);
  }

  function authorize(cookie: string, extra: Record<string, string> = {}) {
    const url = new URL('/api/auth/oauth2/authorize', host);
    url.search = new URLSearchParams({
      response_type: 'code',
      client_id: CONSOLE_CLIENT_ID,
      redirect_uri: new URL('/callback', env.CONSOLE_ORIGIN).href,
      scope: 'openid',
      state: 's',
      code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
      code_challenge_method: 'S256',
      resource: env.OPERATOR_RESOURCE,
      ...extra,
    }).toString();
    return exports.default.fetch(url, { headers: { Cookie: cookie }, redirect: 'manual' });
  }

  async function locationOf(res: Response): Promise<URL> {
    const location =
      res.headers.get('location') ?? ((await res.json()) as { url?: string }).url ?? '';
    return new URL(location, host);
  }

  test('another authorize does not extend the session', async () => {
    const { token, cookie, expiresAt } = await abandonedSession();
    await authorize(cookie);
    expect((await expiresAtOf(token)).getTime()).toBeLessThanOrEqual(expiresAt.getTime());
  });

  test('with prompt=login, it is sent to /sign-in and gets no code', async () => {
    const { token, cookie, expiresAt } = await abandonedSession();
    const location = await locationOf(await authorize(cookie, { prompt: 'login' }));
    expect(location.pathname).toBe('/sign-in');
    expect(location.searchParams.get('code')).toBeNull();
    expect((await expiresAtOf(token)).getTime()).toBeLessThanOrEqual(expiresAt.getTime());
  });
});
