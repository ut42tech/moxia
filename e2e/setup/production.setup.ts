import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { createPasskey, invite } from '../src/invite';
import { sessionToken, type Room } from '../src/rooms';
import { signIn } from '../src/sign-in';
import {
  completeState,
  importedSignCount,
  PROGRESS_PATH,
  readProgress,
  STATE_PATH,
  writeProgress,
  writeState,
  type SetupProgress,
} from '../src/state';
import { originsFor, targetName } from '../src/target';
import { newUserContext } from '../src/users';

const origins = originsFor(targetName(process.env));
const ROOM_TITLES = { first: 'e2e', second: 'e2e 2' } as const;

/**
 * Invites the two production test accounts, creates their passkeys in virtual authenticators,
 * creates the two test rooms and saves it all to the state file. Run once, with production's
 * OPERATOR_TOKEN.
 *
 * Every passkey and room is saved to `.state/setup.json` the moment it exists: an invited
 * account whose passkey is lost can never be invited again, and rooms cannot be deleted. A
 * setup that fails part way resumes from that file when run again. `E2E_SUFFIX=2` makes the
 * next pair (`e2e-a2@moxia.dev`) if the passkeys of the first pair were lost.
 */
test('set up production test accounts and rooms', async ({ browser }) => {
  test.setTimeout(180_000);
  if (existsSync(STATE_PATH)) {
    throw new Error(
      `state already exists at ${STATE_PATH}; delete it only if those passkeys are lost`,
    );
  }
  const progress: SetupProgress = await readProgress();
  const save = () => writeProgress(progress);
  const suffix = process.env.E2E_SUFFIX ?? '';

  const users = {
    a: await newUserContext(browser, origins, 'E2E_A'),
    b: await newUserContext(browser, origins, 'E2E_B'),
  };
  try {
    for (const key of ['a', 'b'] as const) {
      const user = users[key];
      const saved = progress.accounts[key];
      if (saved) {
        const { credential } = saved;
        await user.passkeys.add({
          ...credential,
          signCount: importedSignCount(credential.signCount, Date.now()),
        });
        continue;
      }
      const operatorToken = process.env.OPERATOR_TOKEN;
      if (!operatorToken) throw new Error('set OPERATOR_TOKEN to production’s operator token');
      const email = `e2e-${key}${suffix}@moxia.dev`;
      const name = `E2E_${key.toUpperCase()}`;
      let inviteUrl: string;
      try {
        ({ inviteUrl } = await invite(origins, operatorToken, { email, name }));
      } catch (error) {
        if (String(error).includes(' 409 ')) {
          throw new Error(
            `${email} already has a passkey; run again with E2E_SUFFIX=${Number(suffix || 1) + 1}`,
          );
        }
        throw error;
      }
      await createPasskey(user.authPage, inviteUrl);
      const credentials = await user.passkeys.list();
      expect(credentials).toHaveLength(1);
      progress.accounts[key] = { email, name, credential: credentials[0]! };
      await save();
    }

    const a = progress.accounts.a!;
    let app;
    try {
      app = await signIn(users.a.context, origins, users.a.authPage, a.name);
    } finally {
      const [used] = await users.a.passkeys.list();
      if (used) {
        a.credential.signCount = used.signCount;
        await save();
      }
    }

    const authorization = `Bearer ${await sessionToken(app)}`;
    for (const which of ['first', 'second'] as const) {
      if (!progress.rooms[which]) {
        const created = await app.request.post(`${origins.api}/rooms`, {
          headers: { authorization },
        });
        expect(created.status()).toBe(201);
        progress.rooms[which] = ((await created.json()) as { room: Room }).room.id;
        await save();
      }
      const renamed = await app.request.patch(`${origins.api}/rooms/${progress.rooms[which]}`, {
        headers: { authorization, 'content-type': 'application/json' },
        data: { title: ROOM_TITLES[which] },
      });
      expect(renamed.status()).toBe(200);
    }

    const state = completeState(progress);
    if (state === null) throw new Error('setup ended without every account and room');
    await writeState(state);
    await rm(PROGRESS_PATH);
  } catch (error) {
    if (existsSync(PROGRESS_PATH)) {
      throw new Error(
        `${String(error)}\nWhat was made is saved in ${PROGRESS_PATH}; run pnpm e2e:prod:setup again to resume.`,
      );
    }
    throw error;
  } finally {
    await users.a.context.close();
    await users.b.context.close();
  }
});
