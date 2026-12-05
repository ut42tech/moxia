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

/** The `type` of every JSON message `page`'s WebSockets receive from now on. */
function receivedTypes(page: Page): string[] {
  const types: string[] = [];
  page.on('websocket', (ws) => {
    ws.on('framereceived', ({ payload }) => {
      if (typeof payload !== 'string') return;
      try {
        types.push(String((JSON.parse(payload) as { type?: unknown }).type));
      } catch {
        // Not JSON: not a room message.
      }
    });
  });
  return types;
}

/**
 * Spec 0009 end to end: A asks for a summary of the room on the room page (outside mixed
 * reality) and gets it in the panel; B, in the same room, receives no agent output at all.
 * Locally the room is new, so the agent answers with its fixed text for a room with no
 * utterances and calls no model. In production the room may have utterances, so only a
 * non-empty text is asserted.
 */
test('one user’s summary reaches only that user', async ({ browser }) => {
  test.setTimeout(120_000);
  const pair: Fixture = await signedInPair(browser, origins, target, Date.now().toString(36));
  const { a, b } = pair;
  try {
    const toA = receivedTypes(a.page);
    const toB = receivedTypes(b.page);
    const roomId = await openTestRoom(pair);
    await b.page.goto(`${origins.app}/?room=${roomId}`);
    expect(await welcomedRoom(b.page)).toBe(roomId);
    await expect(status(a.page)).toContainText('summary: none');
    await expect(status(b.page)).toContainText('summary: none');

    await a.page.getByRole('button', { name: '要約', exact: true }).click();

    await test.step('A’s summary is done and shown in the panel', async () => {
      await expect(status(a.page)).toContainText('summary: done', { timeout: 60_000 });
      const text = a.page.locator('[data-html-panel-content] [data-summary-text]');
      if (target === 'local') await expect(text).toHaveText('まだ会話がありません。');
      else await expect(text).toHaveText(/\S/);
      expect(toA).toContain('agent-output');
    });

    await test.step('B received no agent output', async () => {
      // B's recorder works: it saw B join.
      expect(toB).toContain('welcome');
      expect(toB).not.toContain('agent-output');
      await expect(status(b.page)).toContainText('summary: none');
    });
  } finally {
    await closePair(pair);
  }
});
