import { env, exports } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';
import { createAuth } from './auth';

// AuthService is what api calls over its service binding (ADR 0012).

const host = 'https://moxia-auth.ut42tech.com';

let users = 0;

async function signedInAs(name: string): Promise<{ userId: string; token: string }> {
  users += 1;
  const ctx = await createAuth(env).$context;
  const user = await ctx.internalAdapter.createUser(
    { email: `service-${users}@example.com`, name, emailVerified: false },
    { method: 'admin' },
  );
  const session = await ctx.internalAdapter.createSession(user.id);
  return { userId: user.id, token: session.token };
}

describe('AuthService', () => {
  test('returns only the id and name for a live session', async () => {
    const { userId, token } = await signedInAs('上原 テスト');
    expect(await exports.AuthService.sessionUser(token)).toEqual({
      id: userId,
      name: '上原 テスト',
    });
  });

  test('returns null after sign-out', async () => {
    const { token } = await signedInAs('サインアウト');
    const res = await exports.default.fetch(`${host}/api/auth/sign-out`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, Origin: 'https://moxia.ut42tech.com' },
    });
    expect(res.ok).toBe(true);
    expect(await exports.AuthService.sessionUser(token)).toBeNull();
  });

  test.each([['not-a-token'], ['']])('returns null for %j', async (token) => {
    expect(await exports.AuthService.sessionUser(token)).toBeNull();
  });

  test('ping answers pong', async () => {
    expect(await exports.AuthService.ping()).toBe('pong');
  });
});
