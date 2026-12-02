import { expect, type BrowserContext, type Page } from '@playwright/test';
import type { Origins } from './target';

/**
 * Signs mr-web in the way a headset does (spec 0003): mr-web shows a code, and `/device` on
 * the auth host approves it with the passkey. `authPage` is the page whose virtual
 * authenticator holds that passkey. Returns mr-web's page, at the room list.
 */
export async function signIn(
  context: BrowserContext,
  origins: Origins,
  authPage: Page,
  name: string,
): Promise<Page> {
  const app = await context.newPage();
  await app.goto(origins.app);
  const code = app.getByText(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  await expect(code).toBeVisible();
  const userCode = (await code.textContent()) ?? '';

  await authPage.goto(new URL('/device', origins.account).href);
  await authPage.getByLabel('コード').fill(userCode);
  await authPage.getByRole('button', { name: '次へ' }).click();
  await authPage.getByRole('button', { name: 'パスキーでサインイン' }).click();
  await authPage.getByRole('button', { name: '承認', exact: true }).click();
  await expect(authPage.getByRole('heading', { name: '承認しました' })).toBeVisible();

  await expect(app.getByText(`${name} としてサインインしています`)).toBeVisible({
    timeout: 30_000,
  });
  return app;
}
