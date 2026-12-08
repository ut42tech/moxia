import type { Browser, BrowserContext, Page } from '@playwright/test';
import { createPasskey, invite, localOperatorToken } from './invite';
import { Passkeys } from './passkey';
import { signIn } from './sign-in';
import { countDeviceRequests } from './device-limit';
import { importedSignCount, readState, withSignCount, writeState, type Account } from './state';
import type { Origins, TargetName } from './target';
import { installEmulator } from './xr';
import { welcomedRoom } from './rooms';

/** One signed-in user: their own context (storage), mr-web's page, and their authenticator. */
export type User = {
  name: string;
  context: BrowserContext;
  page: Page;
  passkeys: Passkeys;
  /** Requests to auth's rate-limited `/device` so far, counted from before the sign-in. */
  deviceRequests: () => number;
};

/** `rooms` is null locally (tests create rooms) and the fixed test rooms in production. */
export type Fixture = { a: User; b: User; rooms: { first: string; second: string } | null };

/** Collects console errors and uncaught exceptions, attached to a failing test's report. */
export const consoleErrors: string[] = [];

/** A context with an authenticator page, collecting its console errors and `/device` calls. */
export async function newUserContext(browser: Browser, origins: Origins, name: string) {
  const context = await browser.newContext();
  const deviceRequests = countDeviceRequests(context, origins);
  context.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(`[${name}] ${message.text()}`);
  });
  context.on('weberror', (error) => consoleErrors.push(`[${name}] ${String(error.error())}`));
  const authPage = await context.newPage();
  const passkeys = await Passkeys.attach(context, authPage);
  return { context, authPage, passkeys, deviceRequests };
}

async function freshUser(
  browser: Browser,
  origins: Origins,
  name: string,
  email: string,
): Promise<User> {
  const user = await registeredUser(browser, origins, { email, name });
  try {
    const page = await signIn(user.context, origins, user.authPage, name);
    return { ...user, page };
  } catch (error) {
    await user.context.close();
    throw error;
  }
}

/** A context whose authenticator page holds one passkey; nothing is signed in yet. */
export type Authenticated = {
  name: string;
  context: BrowserContext;
  authPage: Page;
  passkeys: Passkeys;
  deviceRequests: () => number;
};

/**
 * Loads a production test account's stored passkey into a new context and runs `use` with it.
 * The authenticator counts each use and the server refuses a count that does not grow, so the
 * new count is saved right after `use`, whether or not it succeeded. The context is closed
 * when `use` fails; otherwise it is the caller's.
 */
export async function withStoredPasskey<T>(
  browser: Browser,
  origins: Origins,
  key: 'a' | 'b',
  use: (user: Authenticated) => Promise<T>,
): Promise<T> {
  const account: Account = (await readState()).accounts[key];
  const user = { name: account.name, ...(await newUserContext(browser, origins, account.name)) };
  const { credential } = account;
  await user.passkeys.add({
    ...credential,
    signCount: importedSignCount(credential.signCount, Date.now()),
  });
  let done = false;
  try {
    const result = await use(user);
    done = true;
    return result;
  } finally {
    // Read the count before closing a failed context: the authenticator goes with it.
    const [used] = await user.passkeys.list();
    if (used !== undefined) {
      await writeState(withSignCount(await readState(), key, used.signCount));
    }
    if (!done) await user.context.close();
  }
}

/** Signs a production test account in to mr-web with its stored passkey. */
async function storedUser(browser: Browser, origins: Origins, key: 'a' | 'b'): Promise<User> {
  return withStoredPasskey(browser, origins, key, async (user) => {
    // Production pages have no XR emulator of their own (see xr.ts).
    await installEmulator(user.context);
    const page = await signIn(user.context, origins, user.authPage, user.name);
    return { ...user, page };
  });
}

/**
 * Locally: invites someone fresh and creates their passkey in a new context, without signing
 * anything in (no `/device` approvals, which auth rate-limits).
 */
export async function registeredUser(
  browser: Browser,
  origins: Origins,
  who: { email: string; name: string },
): Promise<Authenticated & { userId: string }> {
  const user = { name: who.name, ...(await newUserContext(browser, origins, who.name)) };
  try {
    const { userId, inviteUrl } = await invite(origins, localOperatorToken(), who);
    await createPasskey(user.authPage, inviteUrl);
    return { ...user, userId };
  } catch (error) {
    await user.context.close();
    throw error;
  }
}

/** Two signed-in users, A and B. Locally they are invited fresh for this run. */
export async function signedInPair(
  browser: Browser,
  origins: Origins,
  target: TargetName,
  run: string,
): Promise<Fixture> {
  if (target === 'production') {
    const state = await readState();
    const a = await storedUser(browser, origins, 'a');
    const b = await storedUser(browser, origins, 'b').catch(async (error: unknown) => {
      await a.context.close();
      throw error;
    });
    return { a, b, rooms: state.rooms };
  }
  const a = await freshUser(browser, origins, `E2E_A_${run}`, `e2e-a-${run}@example.test`);
  const b = await freshUser(browser, origins, `E2E_B_${run}`, `e2e-b-${run}@example.test`).catch(
    async (error: unknown) => {
      await a.context.close();
      throw error;
    },
  );
  return { a, b, rooms: null };
}

export async function closePair(pair: Fixture): Promise<void> {
  await pair.a.context.close();
  await pair.b.context.close();
}

/**
 * Takes A's page into a room for a test: a new room locally, the fixed first test room in
 * production (tests do not add rooms to production's list). Returns the room's id.
 */
export async function openTestRoom(pair: Fixture): Promise<string> {
  const { page } = pair.a;
  if (pair.rooms === null) {
    await page.getByRole('button', { name: '新しいルーム' }).click();
  } else {
    await page.goto(`/?room=${pair.rooms.first}`);
  }
  return welcomedRoom(page);
}
