import { env } from 'cloudflare:workers';
import { Hono } from 'hono';
import { beforeAll, describe, expect, test } from 'vite-plus/test';
import { createAuth } from './auth';
import { ensureConsoleClient } from './console-client';
import { operatorAuth, requirePermission, type Principal } from './operator-auth';
import {
  consoleTokens,
  createSession,
  createUser,
  signedJwt,
  type TokenResponse,
} from './test-tokens';

// Who is calling the operator API: a user with an access token for the operator resource, or
// the machine with the operator token. Mounted on a throwaway app; the real routes are rebuilt
// on it separately.

const app = new Hono<{ Bindings: Env; Variables: { principal: Principal } }>();
app.use('/who', operatorAuth());
app.get('/who', (c) => c.json(c.get('principal')));
app.use('/list', operatorAuth(), requirePermission({ account: ['list'] }));
app.get('/list', (c) => c.json({ ok: true }));

function call(path: string, authorization?: string) {
  return app.request(
    `https://console.moxia.dev${path}`,
    { headers: authorization ? { Authorization: authorization } : {} },
    env,
  );
}

const machine = `Bearer ${env.OPERATOR_TOKEN}`;
const hour = 60 * 60;
const now = () => Math.floor(Date.now() / 1000);

let operatorId = '';
let userId = '';
let operatorTokens: TokenResponse;
let userTokens: TokenResponse;

beforeAll(async () => {
  await ensureConsoleClient(createAuth(env), {
    consoleOrigin: env.CONSOLE_ORIGIN,
    operatorResource: env.OPERATOR_RESOURCE,
  });
  operatorId = await createUser('operator', 'Operator');
  userId = await createUser('user', 'User');
  operatorTokens = await consoleTokens(operatorId);
  userTokens = await consoleTokens(userId);
});

describe('the console client', () => {
  test('ensureConsoleClient can run again', async () => {
    await ensureConsoleClient(createAuth(env), {
      consoleOrigin: env.CONSOLE_ORIGIN,
      operatorResource: env.OPERATOR_RESOURCE,
    });
    const clients = await env.DB.prepare(
      'select "clientId", "redirectUris", "grantTypes", "tokenEndpointAuthMethod", "skipConsent" from "oauthClient"',
    ).all();
    expect(clients.results).toEqual([
      {
        clientId: 'console',
        redirectUris: JSON.stringify([`${env.CONSOLE_ORIGIN}/callback`]),
        grantTypes: JSON.stringify(['authorization_code']),
        tokenEndpointAuthMethod: 'none',
        skipConsent: 1,
      },
    ]);
    const links = await env.DB.prepare(
      'select "clientId", "resourceId" from "oauthClientResource"',
    ).all();
    expect(links.results).toEqual([{ clientId: 'console', resourceId: env.OPERATOR_RESOURCE }]);
  });

  test('its access token is a JWT for the operator resource, for an hour, with no refresh token', () => {
    expect(operatorTokens.token_type.toLowerCase()).toBe('bearer');
    expect(operatorTokens.expires_in).toBe(hour);
    expect(operatorTokens).not.toHaveProperty('refresh_token');
    const parts = operatorTokens.access_token.split('.');
    const body = parts[1] ?? '';
    expect(parts).toHaveLength(3);
    const claims = JSON.parse(atob(body.replace(/-/gu, '+').replace(/_/gu, '/'))) as Record<
      string,
      unknown
    >;
    expect(claims).toMatchObject({
      iss: 'https://auth.moxia.dev/api/auth',
      // With the openid scope the userinfo endpoint is an audience too.
      aud: expect.arrayContaining([env.OPERATOR_RESOURCE]),
      sub: operatorId,
      client_id: 'console',
    });
    expect((claims.exp as number) - (claims.iat as number)).toBe(hour);
  });
});

describe('operatorAuth', () => {
  test('an access token for the operator resource is its user', async () => {
    const res = await call('/who', `Bearer ${userTokens.access_token}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ kind: 'user', userId });
  });

  test('the operator token is the machine', async () => {
    const res = await call('/who', machine);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ kind: 'machine' });
  });

  test('no Authorization header is 401', async () => {
    expect((await call('/who')).status).toBe(401);
  });

  test('a wrong operator token is 401', async () => {
    expect((await call('/who', `${machine}x`)).status).toBe(401);
    expect((await call('/who', `Basic ${env.OPERATOR_TOKEN}`)).status).toBe(401);
  });

  test("the server's own JWT with the right claims passes (control for the two below)", async () => {
    const token = await signedJwt({ sub: userId, aud: env.OPERATOR_RESOURCE, exp: now() + 60 });
    const res = await call('/who', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ kind: 'user', userId });
  });

  test('a token for another audience is 401', async () => {
    const token = await signedJwt({
      sub: userId,
      aud: 'https://app.moxia.dev/api/other',
      exp: now() + 60,
    });
    expect((await call('/who', `Bearer ${token}`)).status).toBe(401);
  });

  test('an expired token is 401', async () => {
    const token = await signedJwt({
      sub: userId,
      aud: env.OPERATOR_RESOURCE,
      iat: now() - 2 * hour,
      exp: now() - hour,
    });
    expect((await call('/who', `Bearer ${token}`)).status).toBe(401);
  });

  test('a malformed JWT is 401, and never reaches the operator token', async () => {
    expect((await call('/who', 'Bearer aaa.bbb.ccc')).status).toBe(401);
    const [, payload, signature] = userTokens.access_token.split('.');
    const forged = `${btoa(JSON.stringify({ alg: 'none' })).replace(/=+$/u, '')}.${payload}.${signature}`;
    expect((await call('/who', `Bearer ${forged}`)).status).toBe(401);
  });

  test('a token from another issuer is 401', async () => {
    const token = await signedJwt({
      iss: 'https://evil.example/api/auth',
      sub: userId,
      aud: env.OPERATOR_RESOURCE,
      exp: now() + 60,
    });
    expect((await call('/who', `Bearer ${token}`)).status).toBe(401);
  });

  test('a banned user is 401 even with a valid token', async () => {
    const id = await createUser('user', 'Banned');
    const { access_token: token } = await consoleTokens(id);
    expect((await call('/who', `Bearer ${token}`)).status).toBe(200);
    await env.DB.prepare('update "user" set "banned" = 1 where "id" = ?').bind(id).run();
    expect((await call('/who', `Bearer ${token}`)).status).toBe(401);
  });

  test('a device sign-in session token is 401', async () => {
    const { token } = await createSession(userId);
    expect((await call('/who', `Bearer ${token}`)).status).toBe(401);
  });
});

describe('requirePermission', () => {
  test('a user without the permission is 403', async () => {
    expect((await call('/list', `Bearer ${userTokens.access_token}`)).status).toBe(403);
  });

  test('an operator passes', async () => {
    const res = await call('/list', `Bearer ${operatorTokens.access_token}`);
    expect(res.status).toBe(200);
  });

  test('a user demoted after the token was issued is 403', async () => {
    const id = await createUser('operator', 'Demoted');
    const { access_token: token } = await consoleTokens(id);
    expect((await call('/list', `Bearer ${token}`)).status).toBe(200);
    await env.DB.prepare(`update "user" set "role" = 'user' where "id" = ?`).bind(id).run();
    expect((await call('/list', `Bearer ${token}`)).status).toBe(403);
  });

  test('the machine passes', async () => {
    expect((await call('/list', machine)).status).toBe(200);
  });

  test('a token whose user no longer exists is 403', async () => {
    const gone = await signedJwt({
      sub: 'no-such-user',
      aud: env.OPERATOR_RESOURCE,
      exp: now() + 60,
    });
    expect((await call('/list', `Bearer ${gone}`)).status).toBe(403);
  });

  test('without a caller it is 401, before any permission check', async () => {
    expect((await call('/list')).status).toBe(401);
  });
});
