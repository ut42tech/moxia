import { existsSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { createPasskey, invite } from '../src/invite';
import type { StoredCredential } from '../src/passkey';
import { sessionToken, type Room } from '../src/rooms';
import { signIn } from '../src/sign-in';
import { STATE_PATH, writeState, type Account } from '../src/state';
import { originsFor } from '../src/target';
import { newUserContext } from '../src/users';

const origins = originsFor('production');
const ROOM_TITLES = { first: 'e2e', second: 'e2e 2' } as const;

/**
 * Invites the two production test accounts, creates their passkeys in virtual authenticators,
 * creates the two test rooms and saves it all to the state file. Run once, with production's
 * OPERATOR_TOKEN. `E2E_SUFFIX=2` makes the next pair (`e2e-a2@moxia.dev`) if the state file
 * of the first pair was lost.
 */
test('set up production test accounts and rooms', async ({ browser }) => {
  test.setTimeout(180_000);
  if (existsSync(STATE_PATH)) {
    throw new Error(
      `state already exists at ${STATE_PATH}; delete it only if those passkeys are lost`,
    );
  }
  const operatorToken = process.env.OPERATOR_TOKEN;
  if (!operatorToken) throw new Error('set OPERATOR_TOKEN to production’s operator token');
  const suffix = process.env.E2E_SUFFIX ?? '';

  const users = [];
  for (const key of ['a', 'b'] as const) {
    const email = `e2e-${key}${suffix}@moxia.dev`;
    const name = `E2E ${key.toUpperCase()}`;
    const user = await newUserContext(browser, name);
    let inviteUrl: string;
    try {
      inviteUrl = await invite(origins, operatorToken, { email, name });
    } catch (error) {
      if (String(error).includes(' 409 ')) {
        throw new Error(
          `${email} already has a passkey; run again with E2E_SUFFIX=${Number(suffix || 1) + 1}`,
        );
      }
      throw error;
    }
    await createPasskey(user.authPage, inviteUrl);
    users.push({ key, email, name, ...user });
  }
  const [a, b] = users;
  if (a === undefined || b === undefined) throw new Error('unreachable');

  const app = await signIn(a.context, origins, a.authPage, a.name);
  const authorization = `Bearer ${await sessionToken(app)}`;
  const rooms = { first: '', second: '' };
  for (const which of ['first', 'second'] as const) {
    const created = await app.request.post(`${origins.api}/rooms`, { headers: { authorization } });
    expect(created.status()).toBe(201);
    const { room } = (await created.json()) as { room: Room };
    const renamed = await app.request.patch(`${origins.api}/rooms/${room.id}`, {
      headers: { authorization, 'content-type': 'application/json' },
      data: { title: ROOM_TITLES[which] },
    });
    expect(renamed.status()).toBe(200);
    rooms[which] = room.id;
  }

  const only = async (user: typeof a): Promise<StoredCredential> => {
    const credentials = await user.passkeys.list();
    expect(credentials).toHaveLength(1);
    return credentials[0] as StoredCredential;
  };
  const account = async (user: typeof a): Promise<Account> => ({
    email: user.email,
    name: user.name,
    credential: await only(user),
  });
  await writeState({ version: 1, accounts: { a: await account(a), b: await account(b) }, rooms });
  await a.context.close();
  await b.context.close();
});
