import { expect, test } from '@playwright/test';

test('mr-web loads and asks for sign-in or checks the session', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText(/確認しています…|Moxia にサインイン/).first()).toBeVisible();
});
