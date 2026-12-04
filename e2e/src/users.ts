import type { Browser, BrowserContext, Page } from '@playwright/test';
import { createPasskey, invite, localOperatorToken } from './invite';
import { Passkeys } from './passkey';
import { signIn } from './sign-in';
import { countDeviceRequests } from './device-limit';
import {
  importedSignCount,
  readState,
  withSignCount,
  writeState,
  type Account,
  type ProductionState,
} from './state';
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

async function freshUser(browser: Browser, origins: Origins, name: string, email: string) {
  const { context, authPage, passkeys, deviceRequests } = await newUserContext(
    browser,
    origins,
    name,
  );
  try {
    await createPasskey(authPage, await invite(origins, localOperatorToken(), { email, name }));
    const page = await signIn(context, origins, authPage, name);
    return { name, context, page, passkeys, deviceRequests };
  } catch (error) {
    await context.close();
    throw error;
  }
}

/**
 * Signs a production test account in with its stored passkey. The authenticator counts each
 * use and the server refuses a count that does not grow, so the new count is saved right
 * after the attempt, whether or not the sign-in succeeded.
 */
async function storedUser(
  browser: Browser,
  origins: Origins,
  state: ProductionState,
  key: 'a' | 'b',
): Promise<User> {
  const account: Account = state.accounts[key];
  const { context, authPage, passkeys, deviceRequests } = await newUserContext(
    browser,
    origins,
    account.name,
  );
  // Production pages have no XR emulator of their own (see xr.ts).
  await installEmulator(context);
  const { credential } = account;
  await passkeys.add({
    ...credential,
    signCount: importedSignCount(credential.signCount, Date.now()),
  });
  let signedIn = false;
  try {
    const page = await signIn(context, origins, authPage, account.name);
    signedIn = true;
    return { name: account.name, context, page, passkeys, deviceRequests };
  } finally {
    // Read the count before closing a failed sign-in's context: the authenticator goes with it.
    const [used] = await passkeys.list();
    if (used !== undefined) {
      await writeState(withSignCount(await readState(), key, used.signCount));
    }
    if (!signedIn) await context.close();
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
    const a = await storedUser(browser, origins, state, 'a');
    const b = await storedUser(browser, origins, state, 'b').catch(async (error: unknown) => {
      await a.context.close();
      throw error;
    });
    return { a, b, rooms: state.rooms };
  }
  const a = await freshUser(browser, origins, `E2E A ${run}`, `e2e-a-${run}@example.test`);
  const b = await freshUser(browser, origins, `E2E B ${run}`, `e2e-b-${run}@example.test`).catch(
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
