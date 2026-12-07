import { expect, type Page, type Request } from '@playwright/test';
import type { Origins } from './target';

/**
 * Signs the operator console in the way a person does: the console sends the browser to auth's
 * authorization endpoint, which shows account-web's `/sign-in`; the passkey is used there and
 * the browser comes back to the console's `/callback`, then `/`. `authPage` must be the page
 * whose virtual authenticator holds the passkey, so the whole redirect happens on it.
 *
 * Returns the pathnames of the pages loaded from account-web, so a test can tell that no other
 * page came between `/sign-in` and the way back. The consent page would be `/sign-in` again
 * (auth's `consentPage`), so only page loads count, not the router's changes to the address.
 */
export async function signInToConsole(authPage: Page, origins: Origins): Promise<string[]> {
  const account = new URL(origins.account).origin;
  const visited: string[] = [];
  const onRequest = (request: Request) => {
    if (!request.isNavigationRequest() || request.frame() !== authPage.mainFrame()) return;
    const url = new URL(request.url());
    // The authorize endpoint is on the same host; it only redirects.
    if (url.origin === account && !url.pathname.startsWith('/api/')) visited.push(url.pathname);
  };
  authPage.on('request', onRequest);
  try {
    await authPage.goto(origins.console);
    await expect(authPage).toHaveURL(
      (url) => url.origin === account && url.pathname === '/sign-in',
    );
    await expect(
      authPage.getByRole('heading', { name: 'Moxia コンソール にサインイン' }),
    ).toBeVisible();
    await authPage.getByRole('button', { name: 'パスキーでサインイン' }).click();
    await expect(authPage).toHaveURL(
      (url) => url.origin === new URL(origins.console).origin && url.pathname === '/',
      { timeout: 30_000 },
    );
    await expect(authPage.getByText('サインインしています…')).toBeHidden();
  } finally {
    authPage.off('request', onRequest);
  }
  return visited;
}

/** The console's access token, which it keeps in sessionStorage (`console.token`). */
export async function consoleToken(page: Page): Promise<string> {
  const stored = await page.evaluate(() => sessionStorage.getItem('console.token'));
  if (!stored) throw new Error('the console has no access token');
  return (JSON.parse(stored) as { token: string }).token;
}

/** Calls the operator API on the console's host with a token, as the console does. */
export function operatorRequest(origins: Origins, path: string, token: string): Promise<Response> {
  return fetch(new URL(`/api/operator${path}`, origins.console), {
    headers: { authorization: `Bearer ${token}` },
  });
}

/** Whether a session cookie is left on this browser for the auth host (account-web's origin). */
export async function hasAuthSession(page: Page, origins: Origins): Promise<boolean> {
  const res = await page.request.get(new URL('/api/auth/get-session', origins.account).href);
  expect(res.ok()).toBe(true);
  return (await res.json()) !== null;
}

/** Locally: creates the console's OAuth client, like `pnpm console-client` (safe to repeat). */
export async function ensureConsoleClient(origins: Origins, operatorToken: string): Promise<void> {
  const res = await fetch(new URL('/api/operator/oauth-clients/console', origins.auth), {
    method: 'PUT',
    headers: { authorization: `Bearer ${operatorToken}` },
  });
  if (res.status !== 200) {
    throw new Error(`console client refused: ${res.status} ${await res.text()}`);
  }
}
