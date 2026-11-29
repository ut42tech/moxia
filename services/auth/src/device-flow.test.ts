import { env, exports } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';
import { createAuth } from './auth';

// The device flow as mr-web (the device) and account-web's /device page (the approver) use
// it. Sessions are created directly, so no passkey ceremony is needed.

const host = 'https://moxia-auth.ut42tech.com';
const app = 'https://moxia.ut42tech.com';
const GRANT = 'urn:ietf:params:oauth:grant-type:device_code';

let users = 0;

/** A user with a session; returns the raw session token, which the bearer plugin accepts. */
async function signedInAs(name: string): Promise<{ userId: string; token: string }> {
  users += 1;
  const ctx = await createAuth(env).$context;
  const user = await ctx.internalAdapter.createUser(
    { email: `device-${users}@example.com`, name, emailVerified: false },
    { method: 'admin' },
  );
  const session = await ctx.internalAdapter.createSession(user.id);
  return { userId: user.id, token: session.token };
}

function call(
  path: string,
  init: { method?: string; body?: unknown; token?: string; origin?: string } = {},
) {
  const headers = new Headers({ Origin: init.origin ?? app });
  if (init.body !== undefined) headers.set('Content-Type', 'application/json');
  if (init.token) headers.set('Authorization', `Bearer ${init.token}`);
  return exports.default.fetch(`${host}${path}`, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

async function newCode() {
  const res = await call('/api/auth/device/code', { body: { client_id: 'mr-web' } });
  expect(res.status).toBe(200);
  return (await res.json()) as { device_code: string; user_code: string };
}

/** Lets the next poll through without waiting for the 5-second interval. */
async function allowNextPoll(deviceCode: string) {
  await env.DB.prepare('update "deviceCode" set "lastPolledAt" = null where "deviceCode" = ?')
    .bind(deviceCode)
    .run();
}

async function poll(deviceCode: string, clientId = 'mr-web') {
  const res = await call('/api/auth/device/token', {
    body: { grant_type: GRANT, device_code: deviceCode, client_id: clientId },
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

const claim = (userCode: string, token: string) =>
  call(`/api/auth/device?user_code=${encodeURIComponent(userCode)}`, { token, origin: host });

const decide = (verb: 'approve' | 'deny', userCode: string, token?: string) =>
  call(`/api/auth/device/${verb}`, { body: { userCode }, token, origin: host });

async function getSession(token: string) {
  const res = await call('/api/auth/get-session', { token });
  return (await res.json()) as { user: { id: string } } | null;
}

describe('device sign-in', () => {
  test('an approved code signs the device in, and sign-out ends the session', async () => {
    const approver = await signedInAs('Approver');
    const code = await newCode();

    expect((await poll(code.device_code)).body.error).toBe('authorization_pending');

    const claimed = await claim(code.user_code, approver.token);
    expect(claimed.status).toBe(200);
    expect(await claimed.json()).toMatchObject({ status: 'pending', client_id: 'mr-web' });

    const approved = await decide('approve', code.user_code, approver.token);
    expect(await approved.json()).toEqual({ success: true });

    await allowNextPoll(code.device_code);
    const granted = await poll(code.device_code);
    expect(granted.status).toBe(200);
    expect(granted.body).toMatchObject({
      access_token: expect.any(String),
      token_type: 'Bearer',
    });
    const deviceToken = granted.body.access_token as string;

    expect((await getSession(deviceToken))?.user.id).toBe(approver.userId);

    const signOut = await call('/api/auth/sign-out', { method: 'POST', token: deviceToken });
    expect(signOut.status).toBe(200);
    expect(await getSession(deviceToken)).toBeNull();
  });

  test('the code is used up by the first token', async () => {
    const approver = await signedInAs('Approver');
    const code = await newCode();
    await claim(code.user_code, approver.token);
    await decide('approve', code.user_code, approver.token);
    expect((await poll(code.device_code)).status).toBe(200);

    await allowNextPoll(code.device_code);
    const again = await poll(code.device_code);
    expect(again.status).toBe(400);
    expect(again.body.error).toBe('invalid_grant');
  });

  test('approving an unclaimed code is refused', async () => {
    const approver = await signedInAs('Approver');
    const code = await newCode();

    expect((await decide('approve', code.user_code, approver.token)).status).toBe(400);
    expect((await poll(code.device_code)).body.error).toBe('authorization_pending');
  });

  test('a code claimed by one account cannot be approved by another', async () => {
    const a = await signedInAs('A');
    const b = await signedInAs('B');
    const code = await newCode();
    await claim(code.user_code, a.token);

    // B sees the code, but not as one it may decide.
    const seenByB = (await (await claim(code.user_code, b.token)).json()) as object;
    expect(seenByB).not.toHaveProperty('client_id');
    expect((await decide('approve', code.user_code, b.token)).status).toBe(403);
    expect((await poll(code.device_code)).body.error).toBe('authorization_pending');
  });

  test('a denied code gives access_denied', async () => {
    const approver = await signedInAs('Approver');
    const code = await newCode();
    await claim(code.user_code, approver.token);
    expect(await (await decide('deny', code.user_code, approver.token)).json()).toEqual({
      success: true,
    });

    const res = await poll(code.device_code);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('access_denied');
  });

  test('an expired code gives expired_token', async () => {
    const approver = await signedInAs('Approver');
    const code = await newCode();
    await env.DB.prepare('update "deviceCode" set "expiresAt" = ? where "deviceCode" = ?')
      .bind(new Date(Date.now() - 1000).toISOString(), code.device_code)
      .run();

    const claimed = await claim(code.user_code, approver.token);
    expect(claimed.status).toBe(400);
    expect(((await claimed.json()) as { error: string }).error).toBe('expired_token');

    const res = await poll(code.device_code);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('expired_token');
  });

  test('polling faster than the interval gives slow_down', async () => {
    const code = await newCode();
    await poll(code.device_code);
    const res = await poll(code.device_code);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('slow_down');
  });

  test('a code is redeemed only by mr-web', async () => {
    const code = await newCode();
    const res = await poll(code.device_code, 'someone-else');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('invalid_client');
  });

  test('approve without a session is refused', async () => {
    const code = await newCode();
    expect((await decide('approve', code.user_code)).status).toBe(401);
  });

  test('the user code is accepted in lower case with a hyphen', async () => {
    const approver = await signedInAs('Approver');
    const code = await newCode();
    const typed = `${code.user_code.slice(0, 4)}-${code.user_code.slice(4)}`.toLowerCase();
    const claimed = await claim(typed, approver.token);
    expect(await claimed.json()).toMatchObject({ status: 'pending', client_id: 'mr-web' });
    expect(await (await decide('approve', typed, approver.token)).json()).toEqual({
      success: true,
    });
  });
});
