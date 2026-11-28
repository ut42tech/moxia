import { env } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';
import { INVITE_TTL_MS, InviteStore } from './invites';

let counter = 0;

async function addUser(): Promise<{ id: string; email: string; name: string }> {
  const n = `${Date.now()}-${counter++}`;
  const user = { id: `u-${n}`, email: `u-${n}@example.com`, name: `User ${n}` };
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

describe('InviteStore', () => {
  test('issue then findOpen returns the user; the token is not stored', async () => {
    const user = await addUser();
    const store = new InviteStore(env.DB);
    const { token, expiresAt } = await store.issue(user.id);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(expiresAt).toBeGreaterThan(Date.now() + INVITE_TTL_MS - 5000);
    expect(await store.findOpen(token)).toEqual({
      userId: user.id,
      email: user.email,
      name: user.name,
    });
    const row = await env.DB.prepare('select "tokenHash" from "invite" where "userId" = ?')
      .bind(user.id)
      .first<{ tokenHash: string }>();
    expect(row?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.tokenHash).not.toBe(token);
  });

  test('findOpen is null for an unknown token', async () => {
    expect(await new InviteStore(env.DB).findOpen('nope')).toBeNull();
  });

  test('findOpen is null after consume', async () => {
    const user = await addUser();
    const store = new InviteStore(env.DB);
    const { token } = await store.issue(user.id);
    expect(await store.consume(token, user.id)).toBe(true);
    expect(await store.findOpen(token)).toBeNull();
  });

  test('findOpen is null once expired', async () => {
    const user = await addUser();
    const { token } = await new InviteStore(env.DB).issue(user.id);
    const later = new InviteStore(env.DB, () => Date.now() + INVITE_TTL_MS + 1);
    expect(await later.findOpen(token)).toBeNull();
    expect(await later.consume(token, user.id)).toBe(false);
  });

  test('a second issue replaces the first, leaving one row', async () => {
    const user = await addUser();
    const store = new InviteStore(env.DB);
    const first = await store.issue(user.id);
    const second = await store.issue(user.id);
    expect(await store.findOpen(first.token)).toBeNull();
    expect(await store.findOpen(second.token)).not.toBeNull();
    const count = await env.DB.prepare('select count(*) as n from "invite" where "userId" = ?')
      .bind(user.id)
      .first<{ n: number }>();
    expect(count?.n).toBe(1);
  });

  test('a user with a passkey has no open invite', async () => {
    const user = await addUser();
    const store = new InviteStore(env.DB);
    const { token } = await store.issue(user.id);
    await addPasskey(user.id);
    expect(await store.findOpen(token)).toBeNull();
    expect(await store.consume(token, user.id)).toBe(false);
  });

  test('consume for another user is false and the invite stays open', async () => {
    const user = await addUser();
    const other = await addUser();
    const store = new InviteStore(env.DB);
    const { token } = await store.issue(user.id);
    expect(await store.consume(token, other.id)).toBe(false);
    expect(await store.findOpen(token)).not.toBeNull();
  });

  test('consume twice: true then false', async () => {
    const user = await addUser();
    const store = new InviteStore(env.DB);
    const { token } = await store.issue(user.id);
    expect(await store.consume(token, user.id)).toBe(true);
    expect(await store.consume(token, user.id)).toBe(false);
  });
});
