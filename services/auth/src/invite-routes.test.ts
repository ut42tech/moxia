import { env, exports } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';

const host = 'https://auth.moxia.dev';

const lookup = (token: string) => exports.default.fetch(`${host}/api/invites/${token}`);

async function invite(email: string) {
  const res = await exports.default.fetch(`${host}/api/operator/invites`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${env.OPERATOR_TOKEN}` },
    body: JSON.stringify({ email, name: 'Done' }),
  });
  return res.json<{ userId: string; inviteUrl: string }>();
}

async function addPasskey(userId: string): Promise<void> {
  await env.DB.prepare(
    'insert into "passkey" ("id","publicKey","userId","credentialID","counter","deviceType","backedUp") values (?,?,?,?,0,?,0)',
  )
    .bind(`pk-${userId}`, 'key', userId, `cred-${userId}`, 'singleDevice')
    .run();
}

describe('GET /api/invites/:token', () => {
  test('an unknown token is a 404', async () => {
    const res = await lookup('A'.repeat(43));
    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'invite_not_found' });
  });

  test('a token whose user registered a passkey is a 404', async () => {
    const { userId, inviteUrl } = await invite(`done-${crypto.randomUUID()}@example.com`);
    await addPasskey(userId);
    expect((await lookup(inviteUrl.split('/').at(-1)!)).status).toBe(404);
  });
});
