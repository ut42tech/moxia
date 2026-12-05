import { expect, test, type Page } from '@playwright/test';
import { welcomedRoom } from '../src/rooms';
import { originsFor, targetName } from '../src/target';
import { closePair, consoleErrors, openTestRoom, signedInPair, type Fixture } from '../src/users';

const target = targetName(process.env);
const origins = originsFor(target);

test.afterEach(async ({}, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus && consoleErrors.length > 0) {
    await testInfo.attach('console errors', { body: consoleErrors.join('\n') });
  }
});

const status = (page: Page) => page.locator('pre', { hasText: 'space:' });

/**
 * Spec 0009 end to end: A asks for a summary of the room on the room page (outside mixed
 * reality) and gets it in the panel; B, in the same room, gets nothing. The agent answers a
 * room with no utterances with a fixed short text, and a room with utterances through the
 * model, so the text itself is not asserted.
 */
test('one user’s summary reaches only that user', async ({ browser }) => {
  test.setTimeout(120_000);
  const pair: Fixture = await signedInPair(browser, origins, target, Date.now().toString(36));
  const { a, b } = pair;
  try {
    const roomId = await openTestRoom(pair);
    await b.page.goto(`${origins.app}/?room=${roomId}`);
    expect(await welcomedRoom(b.page)).toBe(roomId);
    await expect(status(a.page)).toContainText('summary: none');
    await expect(status(b.page)).toContainText('summary: none');

    await a.page.getByRole('button', { name: '要約', exact: true }).click();

    await test.step('A’s summary is done and shown in the panel', async () => {
      await expect(status(a.page)).toContainText('summary: done', { timeout: 60_000 });
      await expect(a.page.locator('[data-html-panel-content]')).toHaveText(/\S/);
    });

    await test.step('B has no summary', async () => {
      await expect(status(b.page)).toContainText('summary: none');
      await expect(b.page.locator('[data-html-panel-content]')).not.toHaveText(/要約/);
    });
  } finally {
    await closePair(pair);
  }
});
