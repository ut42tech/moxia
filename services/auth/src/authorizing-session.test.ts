import { describe, expect, test } from 'vite-plus/test';
import {
  AUTHORIZING_SESSION_SECONDS,
  limitAuthorizingSession,
  sessionIdOf,
  type HookContext,
} from './authorizing-session';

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
