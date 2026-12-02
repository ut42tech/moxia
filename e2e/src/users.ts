import type { Browser, BrowserContext, Page } from '@playwright/test';
import { createPasskey, invite, localOperatorToken } from './invite';
import { Passkeys } from './passkey';
import { signIn } from './sign-in';
import type { Origins, TargetName } from './target';

/** One signed-in user: their own context (storage), mr-web's page, and their authenticator. */
export type User = { name: string; context: BrowserContext; page: Page; passkeys: Passkeys };

/** `rooms` is null locally (tests create rooms) and the fixed test rooms in production. */
export type Fixture = { a: User; b: User; rooms: { first: string; second: string } | null };

/** Collects console errors and uncaught exceptions, attached to a failing test's report. */
export const consoleErrors: string[] = [];

async function freshUser(browser: Browser, origins: Origins, name: string, email: string) {
  const context = await browser.newContext();
  context.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(`[${name}] ${message.text()}`);
  });
  context.on('weberror', (error) => consoleErrors.push(`[${name}] ${String(error.error())}`));
  const authPage = await context.newPage();
  const passkeys = await Passkeys.attach(context, authPage);
  await createPasskey(authPage, await invite(origins, localOperatorToken(), { email, name }));
  const page = await signIn(context, origins, authPage, name);
  return { name, context, page, passkeys };
}

/** Two signed-in users, A and B. Locally they are invited fresh for this run. */
export async function signedInPair(
  browser: Browser,
  origins: Origins,
  target: TargetName,
  run: string,
): Promise<Fixture> {
  if (target === 'production') throw new Error('production accounts are not set up yet');
  const a = await freshUser(browser, origins, `E2E A ${run}`, `e2e-a-${run}@example.test`);
  const b = await freshUser(browser, origins, `E2E B ${run}`, `e2e-b-${run}@example.test`);
  return { a, b, rooms: null };
}

export async function closePair(pair: Fixture): Promise<void> {
  await pair.a.context.close();
  await pair.b.context.close();
}
