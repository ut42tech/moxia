import { env, exports } from 'cloudflare:workers';
import { APIError } from 'better-auth/api';
import { describe, expect, test } from 'vite-plus/test';
import { inviteRegistration, NO_INVITES, type PasskeyRegistration } from './invite-registration';
import { InviteStore } from './invites';

const host = 'https://moxia-auth.ut42tech.com';

let counter = 0;

async function addUser(): Promise<{ id: string; email: string; name: string }> {
  const n = `${Date.now()}-${counter++}`;
  const user = { id: `r-${n}`, email: `r-${n}@example.com`, name: `Reg ${n}` };
  await env.DB.prepare(
    'insert into "user" ("id","name","email","emailVerified","createdAt","updatedAt") values (?,?,?,0,?,?)',
  )
    .bind(user.id, user.name, user.email, new Date().toISOString(), new Date().toISOString())
    .run();
  return user;
}

async function addPasskey(userId: string): Promise<void> {
  await env.DB.prepare(
    'insert into "passkey" ("id","publicKey","userId","credentialID","counter","deviceType","backedUp") values (?,?,?,?,0,?,0)',
  )
    .bind(`pk-${userId}`, 'key', userId, `cred-${userId}`, 'singleDevice')
    .run();
}

async function usedAt(userId: string): Promise<number | null> {
  const row = await env.DB.prepare('select "usedAt" from "invite" where "userId" = ?')
    .bind(userId)
    .first<{ usedAt: number | null }>();
  return row?.usedAt ?? null;
}

async function expectInvalid(res: Response): Promise<void> {
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({ message: 'invite is not valid' });
}

const registerOptions = (context?: string) =>
  exports.default.fetch(
    `${host}/api/auth/passkey/generate-register-options${
      context === undefined ? '' : `?context=${encodeURIComponent(context)}`
    }`,
  );

type AfterVerificationArgs = Parameters<NonNullable<PasskeyRegistration['afterVerification']>>[0];

/** Only `user` and `context` matter to the gate; the rest comes from the ceremony. */
function afterVerification(
  registration: PasskeyRegistration,
  userId: string,
  context: string | null,
) {
  const args = { user: { id: userId, name: userId }, context } as AfterVerificationArgs;
  return registration.afterVerification!(args);
}

describe('passkey registration options', () => {
  test('an open invite gets options for its user: discoverable, user verification required', async () => {
    const user = await addUser();
    const { token } = await new InviteStore(env.DB).issue(user.id);
    const res = await registerOptions(token);
    expect(res.status).toBe(200);
    const body = await res.json<{
      user: { name: string; displayName: string };
      authenticatorSelection: { residentKey: string; userVerification: string };
    }>();
    expect(body.user).toMatchObject({ name: user.email, displayName: user.name });
    expect(body.authenticatorSelection).toMatchObject({
      residentKey: 'required',
      userVerification: 'required',
    });
  });

  test('no invite token is a 400', async () => {
    await expectInvalid(await registerOptions());
    await expectInvalid(await registerOptions(''));
  });

  test('an unknown token is a 400', async () => {
    await expectInvalid(await registerOptions('not-a-token'));
  });

  test('a used token is a 400', async () => {
    const user = await addUser();
    const store = new InviteStore(env.DB);
    const { token } = await store.issue(user.id);
    expect(await store.consume(token, user.id)).toBe(true);
    await expectInvalid(await registerOptions(token));
  });

  test('an expired token is a 400', async () => {
    const user = await addUser();
    const { token } = await new InviteStore(env.DB).issue(user.id);
    await env.DB.prepare('update "invite" set "expiresAt" = ? where "userId" = ?')
      .bind(Date.now() - 1000, user.id)
      .run();
    await expectInvalid(await registerOptions(token));
  });

  test('a replaced token is a 400', async () => {
    const user = await addUser();
    const store = new InviteStore(env.DB);
    const first = await store.issue(user.id);
    await store.issue(user.id);
    await expectInvalid(await registerOptions(first.token));
  });

  test('a token whose user already has a passkey is a 400', async () => {
    const user = await addUser();
    const { token } = await new InviteStore(env.DB).issue(user.id);
    await addPasskey(user.id);
    await expectInvalid(await registerOptions(token));
  });
});

describe('inviteRegistration afterVerification', () => {
  test('no invite token is refused, even for a known user', async () => {
    const user = await addUser();
    const registration = inviteRegistration(new InviteStore(env.DB));
    const attempt = afterVerification(registration, user.id, null);
    await expect(attempt).rejects.toBeInstanceOf(APIError);
    await expect(attempt).rejects.toMatchObject({
      statusCode: 400,
      message: 'invite is not valid',
    });
  });

  test("another user's invite is refused and stays open", async () => {
    const user = await addUser();
    const other = await addUser();
    const store = new InviteStore(env.DB);
    const { token } = await store.issue(user.id);
    const attempt = afterVerification(inviteRegistration(store), other.id, token);
    await expect(attempt).rejects.toBeInstanceOf(APIError);
    await expect(attempt).rejects.toMatchObject({ statusCode: 400 });
    expect(await store.findOpen(token)).not.toBeNull();
    expect(await usedAt(user.id)).toBeNull();
  });

  test('the invited user passes and the invite is used', async () => {
    const user = await addUser();
    const store = new InviteStore(env.DB);
    const { token } = await store.issue(user.id);
    await expect(afterVerification(inviteRegistration(store), user.id, token)).resolves.toBe(
      undefined,
    );
    expect(await usedAt(user.id)).not.toBeNull();
    expect(await store.findOpen(token)).toBeNull();
  });

  test('the same invite cannot be used twice', async () => {
    const user = await addUser();
    const store = new InviteStore(env.DB);
    const { token } = await store.issue(user.id);
    const registration = inviteRegistration(store);
    await afterVerification(registration, user.id, token);
    await expect(afterVerification(registration, user.id, token)).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  test('NO_INVITES refuses every token', async () => {
    const user = await addUser();
    const { token } = await new InviteStore(env.DB).issue(user.id);
    const attempt = afterVerification(inviteRegistration(NO_INVITES), user.id, token);
    await expect(attempt).rejects.toMatchObject({ statusCode: 400 });
    expect(await usedAt(user.id)).toBeNull();
  });
});
