import { env, exports } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';
import { inviteRoutes } from './invite-routes';

const host = 'https://moxia-auth.ut42tech.com';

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

const lookup = (token: string) => exports.default.fetch(`${host}/api/invites/${token}`);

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
}

describe('POST /api/operator/invites', () => {
  test('a new address gets a user and an invite link', async () => {
    const email = `new-${unique()}@example.com`;
    const res = await invite({ email, name: 'New User' });
    expect(res.status).toBe(201);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json<Created>();
    expect(body.inviteUrl).toMatch(
      /^https:\/\/moxia-auth\.ut42tech\.com\/invite\/[A-Za-z0-9_-]{43}$/,
    );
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

  test('without OPERATOR_TOKEN every request is a 503', async () => {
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
      const res = await inviteRoutes.request(
        '/api/operator/invites',
        { method: 'POST', headers, body },
        bindings,
      );
      expect(res.status).toBe(503);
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

describe('GET /api/invites/:token', () => {
  test('an unknown token is a 404', async () => {
    const res = await lookup('A'.repeat(43));
    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'invite_not_found' });
  });

  test('a token whose user registered a passkey is a 404', async () => {
    const res = await invite({ email: `done-${unique()}@example.com`, name: 'Done' });
    const { userId, inviteUrl } = await res.json<Created>();
    await addPasskey(userId);
    expect((await lookup(tokenOf(inviteUrl))).status).toBe(404);
  });
});
