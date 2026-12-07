import { expect, test, type Page } from '@playwright/test';
import {
  consoleToken,
  ensureConsoleClient,
  hasAuthSession,
  operatorRequest,
  signInToConsole,
} from '../src/console';
import { appoint, localOperatorToken } from '../src/invite';
import { originsFor, targetName } from '../src/target';
import { consoleErrors, registeredUser, withStoredPasskey } from '../src/users';

const target = targetName(process.env);
const origins = originsFor(target);

test.afterEach(async ({}, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus && consoleErrors.length > 0) {
    await testInfo.attach('console errors', { body: consoleErrors.join('\n') });
  }
});

/** The redirect visited account-web's `/sign-in` once and nothing else (no consent page). */
function expectSignInOnly(visited: string[]): void {
  expect(visited).toEqual(['/sign-in']);
}

/** The console's row of an account, by its exact address (`p-…` is in `e2e-op-…` too). */
function accountRow(page: Page, email: string) {
  return page.getByRole('listitem').filter({ has: page.getByText(email, { exact: true }) });
}

/** The console refuses a signed-in non-operator: its page, and the API with its token. */
async function expectNotOperator(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: '運営者ではありません' })).toBeVisible();
  const res = await operatorRequest(origins, '/accounts', await consoleToken(page));
  expect(res.status).toBe(403);
}

test.describe('local', () => {
  // Production's test accounts stay ordinary users, and inviting there would leave accounts.
  test.skip(target !== 'local', 'local only');

  test.beforeAll(async () => {
    await ensureConsoleClient(origins, localOperatorToken());
  });

  test('an operator signs in by redirect, invites someone, and appoints and dismisses another', async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const run = Date.now().toString(36);
    const operator = await registeredUser(browser, origins, {
      email: `e2e-op-${run}@example.test`,
      name: `E2E Op ${run}`,
    });
    const other = await registeredUser(browser, origins, {
      email: `e2e-b-${run}@example.test`,
      name: `E2E B ${run}`,
    }).catch(async (error: unknown) => {
      await operator.context.close();
      throw error;
    });
    try {
      await appoint(origins, localOperatorToken(), operator.userId);
      const page = operator.authPage;

      await test.step('signs in through /sign-in, with no consent page', async () => {
        expectSignInOnly(await signInToConsole(page, origins));
        await expect(page.getByRole('heading', { name: '招待する' })).toBeVisible();
      });

      await test.step('invites an address with the email off and sees the link', async () => {
        const name = `P ${run}`;
        const email = `p-${run}@example.test`;
        await page.getByLabel('表示名').fill(name);
        await page.getByLabel('メールアドレス').fill(email);
        await page.getByRole('checkbox', { name: '招待メールを送る' }).uncheck();
        await page.getByRole('button', { name: '招待リンクを作る' }).click();
        const alert = page.getByRole('alert').filter({ hasText: `${name} さんの招待リンク` });
        await expect(alert).toBeVisible();
        await expect(alert).not.toContainText('メール');
        await expect(alert.locator('code')).toHaveText(
          new RegExp(`^${origins.account}/invite/[^/]+$`),
        );
        await expect(accountRow(page, email)).toContainText('招待中');
      });

      const row = accountRow(page, `e2e-b-${run}@example.test`);

      await test.step('appoints another account after a confirmation card', async () => {
        await row.getByRole('button', { name: '運営者にする' }).click();
        const card = page.getByRole('dialog', { name: '運営者にしますか？' });
        await expect(card).toContainText(`${other.name} さんは`);
        await card.getByRole('button', { name: '運営者にする' }).click();
        await expect(card).toBeHidden();
        await expect(row.getByText('運営者', { exact: true })).toBeVisible();
      });

      await test.step('dismisses them after a confirmation card', async () => {
        await row.getByRole('button', { name: '運営者から外す' }).click();
        const card = page.getByRole('dialog', { name: '運営者から外しますか？' });
        await card.getByRole('button', { name: '運営者から外す' }).click();
        await expect(card).toBeHidden();
        await expect(row.getByRole('button', { name: '運営者にする' })).toBeVisible();
        await expect(row.getByText('運営者', { exact: true })).toBeHidden();
      });
    } finally {
      await operator.context.close();
      await other.context.close();
    }
  });

  test('a non-operator is refused, and the sign-in leaves no session for /device', async ({
    browser,
  }) => {
    const run = Date.now().toString(36);
    const user = await registeredUser(browser, origins, {
      email: `e2e-c-${run}@example.test`,
      name: `E2E C ${run}`,
    });
    try {
      const page = user.authPage;
      expectSignInOnly(await signInToConsole(page, origins));
      await expectNotOperator(page);

      // /device signs out on load, so check for a left-over session before opening it.
      expect(await hasAuthSession(page, origins)).toBe(false);
      await page.goto(new URL('/device', origins.account).href);
      await page.getByLabel('コード').fill('ABCD-EFGH');
      await page.getByRole('button', { name: '次へ' }).click();
      await expect(page.getByRole('button', { name: 'パスキーでサインイン' })).toBeEnabled();
      expect(await hasAuthSession(page, origins)).toBe(false);
    } finally {
      await user.context.close();
    }
  });
});

test.describe('production', () => {
  test.skip(target !== 'production', 'production only');

  test.beforeAll(async () => {
    // Before the console is deployed its host does not answer; skip without using the passkey.
    const res = await fetch(origins.console).catch(() => null);
    test.skip(res === null, `${origins.console} is not reachable`);
  });

  test('a test account signs in to the console and is refused as a non-operator', async ({
    browser,
  }) => {
    const context = await withStoredPasskey(browser, origins, 'a', async (user) => {
      expectSignInOnly(await signInToConsole(user.authPage, origins));
      await expectNotOperator(user.authPage);
      expect(await hasAuthSession(user.authPage, origins)).toBe(false);
      return user.context;
    });
    await context.close();
  });
});
