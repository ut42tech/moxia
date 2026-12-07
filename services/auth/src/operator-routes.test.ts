import { env, exports } from 'cloudflare:workers';
import { beforeAll, describe, expect, test } from 'vite-plus/test';
import { createAuth } from './auth';
import { ensureConsoleClient } from './console-client';
import { operatorRoutes } from './operator-routes';
import { consoleTokens, createUser } from './test-tokens';

const host = 'https://auth.moxia.dev';

let counter = 0;
const unique = () => `${Date.now()}-${counter++}`;

function invite(body: unknown, token: string | null = env.OPERATOR_TOKEN): Promise<Response> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token !== null) headers.authorization = `Bearer ${token}`;
  return exports.default.fetch(`${host}/api/operator/invites`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

/** The invite token at the end of an invite link. */
const tokenOf = (inviteUrl: string) => inviteUrl.split('/').at(-1)!;

async function usersWithEmail(email: string) {
  const { results } = await env.DB.prepare(
    'select "id","email","name","emailVerified" from "user" where "email" = ?',
  )
    .bind(email)
    .all<{ id: string; email: string; name: string; emailVerified: number }>();
  return results;
}

async function addPasskey(userId: string): Promise<void> {
  await env.DB.prepare(
    'insert into "passkey" ("id","publicKey","userId","credentialID","counter","deviceType","backedUp") values (?,?,?,?,0,?,0)',
  )
    .bind(`pk-${userId}`, 'key', userId, `cred-${userId}`, 'singleDevice')
    .run();
}

interface Created {
  userId: string;
  inviteUrl: string;
  expiresAt: string;
  emailed: boolean;
}

const lookup = (token: string) => exports.default.fetch(`${host}/api/invites/${token}`);

let operatorToken = '';
let userToken = '';
let operatorId = '';

beforeAll(async () => {
  await ensureConsoleClient(createAuth(env), {
    consoleOrigin: env.CONSOLE_ORIGIN,
    operatorResource: env.OPERATOR_RESOURCE,
  });
  operatorId = await createUser('operator', 'Op');
  operatorToken = (await consoleTokens(operatorId)).access_token;
  userToken = (await consoleTokens(await createUser('user', 'Plain'))).access_token;
});

function api(path: string, token: string | null, init: RequestInit = {}): Promise<Response> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token !== null) headers.authorization = `Bearer ${token}`;
  return exports.default.fetch(`${host}/api/operator${path}`, { ...init, headers });
}
const put = (path: string, body: unknown, token: string | null = env.OPERATOR_TOKEN) =>
  api(path, token, { method: 'PUT', body: JSON.stringify(body) });

describe('POST /api/operator/invites', () => {
  test('a new address gets a user and an invite link', async () => {
    const email = `new-${unique()}@example.com`;
    const res = await invite({ email, name: 'New User' });
    expect(res.status).toBe(201);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json<Created>();
    expect(body.inviteUrl).toMatch(/^https:\/\/auth\.moxia\.dev\/invite\/[A-Za-z0-9_-]{43}$/);
    expect(new Date(body.expiresAt).toISOString()).toBe(body.expiresAt);
    expect(Date.parse(body.expiresAt)).toBeGreaterThan(Date.now());

    const users = await usersWithEmail(email);
    expect(users).toEqual([{ id: body.userId, email, name: 'New User', emailVerified: 0 }]);

    const found = await lookup(tokenOf(body.inviteUrl));
    expect(found.status).toBe(200);
    expect(found.headers.get('cache-control')).toBe('no-store');
    expect(await found.json()).toEqual({ name: 'New User', email });
  });

  test('the address is trimmed and lowercased; a second invite replaces the first', async () => {
    const n = unique();
    const first = await invite({ email: ` Foo-${n}@Example.COM `, name: ' Foo ' });
    expect(first.status).toBe(201);
    const second = await invite({ email: `foo-${n}@example.com`, name: 'Foo Two' });
    expect(second.status).toBe(201);
    const a = await first.json<Created>();
    const b = await second.json<Created>();

    expect(b.userId).toBe(a.userId);
    const users = await usersWithEmail(`foo-${n}@example.com`);
    expect(users).toHaveLength(1);
    expect(users[0]?.name).toBe('Foo Two');

    expect((await lookup(tokenOf(a.inviteUrl))).status).toBe(404);
    const found = await lookup(tokenOf(b.inviteUrl));
    expect(await found.json()).toEqual({ name: 'Foo Two', email: `foo-${n}@example.com` });
  });

  test('an address whose user has a passkey is a 409 and nothing changes', async () => {
    const email = `pk-${unique()}@example.com`;
    const first = await invite({ email, name: 'Has Passkey' });
    const { userId } = await first.json<Created>();
    await addPasskey(userId);

    const res = await invite({ email, name: 'Renamed' });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'has_passkey' });
    expect((await usersWithEmail(email))[0]?.name).toBe('Has Passkey');
    const invites = await env.DB.prepare('select count(*) as n from "invite" where "userId" = ?')
      .bind(userId)
      .first<{ n: number }>();
    expect(invites?.n).toBe(1);
  });

  test('no token, a wrong token or a token of another length is a 401', async () => {
    const email = `auth-${unique()}@example.com`;
    const right = env.OPERATOR_TOKEN;
    const wrong = `${right.slice(0, -1)}${right.endsWith('x') ? 'y' : 'x'}`;
    for (const token of [null, '', wrong, 'short', `${right}x`]) {
      expect((await invite({ email, name: 'Nobody' }, token)).status).toBe(401);
    }
    expect(await usersWithEmail(email)).toEqual([]);
  });

  test('without OPERATOR_TOKEN an operator-token request is a 503, and no credential a 401', async () => {
    const unset = { ...env, OPERATOR_TOKEN: undefined } as unknown as Env;
    const short = { ...env, OPERATOR_TOKEN: 'too-short' };
    const body = JSON.stringify({ email: `off-${unique()}@example.com`, name: 'Off' });
    for (const [bindings, token] of [
      [unset, undefined],
      [unset, 'anything'],
      [short, undefined],
      [short, 'too-short'],
    ] as const) {
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (token !== undefined) headers.authorization = `Bearer ${token}`;
      const res = await operatorRoutes.request(
        '/api/operator/invites',
        { method: 'POST', headers, body },
        bindings,
      );
      // Without a bearer there is no operator token to refuse; the caller is just unknown.
      expect(res.status).toBe(token === undefined ? 401 : 503);
    }
  });

  test('bad bodies are a 400', async () => {
    const n = unique();
    for (const body of [
      { email: `no-at-${n}.example.com`, name: 'No At' },
      { email: `empty-${n}@example.com`, name: '' },
      { email: `blank-${n}@example.com`, name: '   ' },
      { email: `long-${n}@example.com`, name: 'x'.repeat(65) },
      { email: `missing-${n}@example.com` },
      'not an object',
    ]) {
      expect((await invite(body)).status).toBe(400);
    }
    const res = await exports.default.fetch(`${host}/api/operator/invites`, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.OPERATOR_TOKEN}` },
      body: '{not json',
    });
    expect(res.status).toBe(400);
  });

  test('a 64-character name is accepted', async () => {
    const res = await invite({ email: `max-${unique()}@example.com`, name: 'x'.repeat(64) });
    expect(res.status).toBe(201);
  });
});

describe('GET /api/operator/me', () => {
  test('the machine has no user and every permission', async () => {
    const res = await api('/me', env.OPERATOR_TOKEN);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      userId: null,
      name: null,
      permissions: { account: ['list', 'invite'], operator: ['appoint', 'dismiss'] },
    });
  });

  test('an operator and a user see their own role', async () => {
    expect(await (await api('/me', operatorToken)).json()).toEqual({
      userId: operatorId,
      name: 'Op',
      permissions: { account: ['list', 'invite'], operator: ['appoint', 'dismiss'] },
    });
    const plain = (await (await api('/me', userToken)).json()) as Record<string, unknown>;
    expect(plain).toMatchObject({ name: 'Plain', permissions: {} });
  });

  test('no caller is 401', async () => {
    expect((await api('/me', null)).status).toBe(401);
  });
});

describe('permissions on the operator routes', () => {
  test('a user is 403 on accounts, invites and roles', async () => {
    expect((await api('/accounts', userToken)).status).toBe(403);
    const body = JSON.stringify({ email: `p-${unique()}@example.com`, name: 'P' });
    expect((await api('/invites', userToken, { method: 'POST', body })).status).toBe(403);
    expect((await put(`/accounts/${operatorId}/role`, { role: 'user' }, userToken)).status).toBe(
      403,
    );
    expect(
      (await put(`/accounts/${operatorId}/role`, { role: 'operator' }, userToken)).status,
    ).toBe(403);
  });

  test('an operator can invite and list', async () => {
    const email = `op-${unique()}@example.com`;
    const res = await api('/invites', operatorToken, {
      method: 'POST',
      body: JSON.stringify({ email, name: 'By Op' }),
    });
    expect(res.status).toBe(201);
    expect((await api('/accounts', operatorToken)).status).toBe(200);
  });
});

describe('GET /api/operator/accounts', () => {
  type Listed = {
    accounts: { userId: string; state: string; email: string; role: string }[];
  };

  test('lists an invited account, and a registered one once it has a passkey', async () => {
    const email = `list-${unique()}@example.com`;
    const { userId } = (await (await invite({ email, name: 'List' })).json()) as Created;
    const before = (await (await api('/accounts', env.OPERATOR_TOKEN)).json()) as Listed;
    expect(before.accounts.find((a) => a.userId === userId)).toMatchObject({
      email,
      state: 'invited',
      role: 'user',
    });
    await addPasskey(userId);
    const after = (await (await api('/accounts', env.OPERATOR_TOKEN)).json()) as Listed;
    expect(after.accounts.find((a) => a.userId === userId)?.state).toBe('registered');
    expect(after.accounts.find((a) => a.userId === operatorId)?.role).toBe('operator');
  });
});

describe('POST /api/operator/invites with sendEmail', () => {
  test('emails the link and still returns it', async () => {
    const res = await invite({
      email: `mail-${unique()}@example.com`,
      name: 'Mail',
      sendEmail: true,
    });
    expect(res.status).toBe(201);
    const body = await res.json<Created>();
    expect(body.emailed).toBe(true);
    expect(body.inviteUrl).toMatch(/\/invite\//u);
  });

  test('does not email by default', async () => {
    const res = await invite({ email: `nomail-${unique()}@example.com`, name: 'No mail' });
    expect((await res.json<Created>()).emailed).toBe(false);
  });
});

describe('PUT /api/operator/accounts/:userId/role', () => {
  async function registered(role: 'user' | 'operator' = 'user'): Promise<string> {
    const id = await createUser(role, 'Reg');
    await addPasskey(id);
    return id;
  }
  const roleOf = async (id: string) =>
    (
      await env.DB.prepare('select "role" from "user" where "id" = ?')
        .bind(id)
        .first<{ role: string }>()
    )?.role;
  const operators = async () =>
    (await env.DB.prepare(`select count(*) as n from "user" where "role" = 'operator'`).first<{
      n: number;
    }>())!.n;

  test('appoints a registered account, and dismisses an operator', async () => {
    const id = await registered();
    const up = await put(`/accounts/${id}/role`, { role: 'operator' });
    expect(up.status).toBe(200);
    expect(await up.json()).toEqual({ userId: id, role: 'operator' });
    expect(await roleOf(id)).toBe('operator');
    const down = await put(`/accounts/${id}/role`, { role: 'user' });
    expect(down.status).toBe(200);
    expect(await down.json()).toEqual({ userId: id, role: 'user' });
    expect(await roleOf(id)).toBe('user');
  });

  test('an operator can appoint with their token', async () => {
    const id = await registered();
    expect((await put(`/accounts/${id}/role`, { role: 'operator' }, operatorToken)).status).toBe(
      200,
    );
  });

  test('an account without a passkey cannot be appointed', async () => {
    const { userId } = (await (
      await invite({ email: `np-${unique()}@example.com`, name: 'NP' })
    ).json()) as Created;
    const res = await put(`/accounts/${userId}/role`, { role: 'operator' });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'not_registered' });
    expect(await roleOf(userId)).toBe('user');
  });

  test('the only operator cannot be dismissed', async () => {
    // Leave one operator: turn the others into users in the database directly.
    const keep = await registered('operator');
    await env.DB.prepare(
      `update "user" set "role" = 'user' where "role" = 'operator' and "id" != ?`,
    )
      .bind(keep)
      .run();
    expect(await operators()).toBe(1);
    const res = await put(`/accounts/${keep}/role`, { role: 'user' });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'last_operator' });
    expect(await roleOf(keep)).toBe('operator');
  });

  test('two operators dismissed at the same moment leave exactly one', async () => {
    const a = await registered('operator');
    const b = await registered('operator');
    await env.DB.prepare(
      `update "user" set "role" = 'user' where "role" = 'operator' and "id" not in (?, ?)`,
    )
      .bind(a, b)
      .run();
    const results = await Promise.all([
      put(`/accounts/${a}/role`, { role: 'user' }),
      put(`/accounts/${b}/role`, { role: 'user' }),
    ]);
    expect(results.map((r) => r.status).toSorted((x, y) => x - y)).toEqual([200, 409]);
    expect(await operators()).toBe(1);
  });

  test('a bad body from someone who cannot change roles is 403, not 400', async () => {
    expect((await put(`/accounts/${operatorId}/role`, { role: 'admin' }, userToken)).status).toBe(
      403,
    );
  });

  test('an unknown account is 404; a bad body is 400', async () => {
    expect((await put('/accounts/nobody/role', { role: 'user' })).status).toBe(404);
    const id = await registered();
    expect((await put(`/accounts/${id}/role`, { role: 'admin' })).status).toBe(400);
    expect((await put(`/accounts/${id}/role`, {})).status).toBe(400);
  });
});

describe('PUT /api/operator/oauth-clients/console', () => {
  const clients = async () =>
    (
      await env.DB.prepare(
        'select "clientId","redirectUris","tokenEndpointAuthMethod","skipConsent" from "oauthClient" where "clientId" = ?',
      )
        .bind('console')
        .all<{ clientId: string; redirectUris: string; skipConsent: number }>()
    ).results;

  test('a user, even an operator, is 403', async () => {
    expect((await put('/oauth-clients/console', {}, operatorToken)).status).toBe(403);
    expect((await put('/oauth-clients/console', {}, userToken)).status).toBe(403);
    expect((await put('/oauth-clients/console', {}, null)).status).toBe(401);
  });

  test('the machine creates or updates it, and twice leaves one client', async () => {
    const first = await put('/oauth-clients/console', {});
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({
      clientId: 'console',
      redirectUri: new URL('/callback', env.CONSOLE_ORIGIN).href,
      resource: env.OPERATOR_RESOURCE,
    });
    expect((await put('/oauth-clients/console', {})).status).toBe(200);
    const rows = await clients();
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0]!.redirectUris)).toEqual([
      new URL('/callback', env.CONSOLE_ORIGIN).href,
    ]);
  });
});
