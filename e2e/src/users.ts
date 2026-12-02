import type { Browser, BrowserContext, Page } from '@playwright/test';
import { createPasskey, invite, localOperatorToken } from './invite';
import { Passkeys } from './passkey';
import { signIn } from './sign-in';
import { readState, withSignCount, writeState, type Account, type ProductionState } from './state';
import type { Origins, TargetName } from './target';

/** One signed-in user: their own context (storage), mr-web's page, and their authenticator. */
export type User = { name: string; context: BrowserContext; page: Page; passkeys: Passkeys };

/** `rooms` is null locally (tests create rooms) and the fixed test rooms in production. */
export type Fixture = { a: User; b: User; rooms: { first: string; second: string } | null };

/** Collects console errors and uncaught exceptions, attached to a failing test's report. */
export const consoleErrors: string[] = [];

/** A context with an authenticator page, collecting its console errors. */
export async function newUserContext(browser: Browser, name: string) {
  const context = await browser.newContext();
  context.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(`[${name}] ${message.text()}`);
  });
  context.on('weberror', (error) => consoleErrors.push(`[${name}] ${String(error.error())}`));
  const authPage = await context.newPage();
  const passkeys = await Passkeys.attach(context, authPage);
  return { context, authPage, passkeys };
}

async function freshUser(browser: Browser, origins: Origins, name: string, email: string) {
  const { context, authPage, passkeys } = await newUserContext(browser, name);
  await createPasskey(authPage, await invite(origins, localOperatorToken(), { email, name }));
  const page = await signIn(context, origins, authPage, name);
  return { name, context, page, passkeys };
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
  const { context, authPage, passkeys } = await newUserContext(browser, account.name);
  await passkeys.add(account.credential);
  try {
    const page = await signIn(context, origins, authPage, account.name);
    return { name: account.name, context, page, passkeys };
  } finally {
    const [used] = await passkeys.list();
    if (used !== undefined) {
      await writeState(withSignCount(await readState(), key, used.signCount));
    }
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
    const b = await storedUser(browser, origins, state, 'b');
    return { a, b, rooms: state.rooms };
  }
  const a = await freshUser(browser, origins, `E2E A ${run}`, `e2e-a-${run}@example.test`);
  const b = await freshUser(browser, origins, `E2E B ${run}`, `e2e-b-${run}@example.test`);
  return { a, b, rooms: null };
}

export async function closePair(pair: Fixture): Promise<void> {
  await pair.a.context.close();
  await pair.b.context.close();
}
