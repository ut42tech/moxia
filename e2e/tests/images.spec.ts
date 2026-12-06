import { expect, test, type Page } from '@playwright/test';
import { roomUtterances } from '../src/room-log';
import { welcomedRoom } from '../src/rooms';
import { originsFor, targetName } from '../src/target';
import { closePair, consoleErrors, openTestRoom, signedInPair, type Fixture } from '../src/users';
import { enterXR } from '../src/xr';

const target = targetName(process.env);
const origins = originsFor(target);

test.afterEach(async ({}, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus && consoleErrors.length > 0) {
    await testInfo.attach('console errors', { body: consoleErrors.join('\n') });
  }
});

const status = (page: Page) => page.locator('pre', { hasText: 'space:' });
const gallery = (page: Page) => page.getByRole('list', { name: 'ギャラリー' });
const space = (page: Page) => page.getByRole('list', { name: '空間の画像' });

/**
 * Presses a button of the room's 2D page. In mixed reality the emulator's canvas lies over
 * the page and would take a pointer click, so the click is sent to the button itself.
 */
const press = (button: ReturnType<Page['getByRole']>) => button.dispatchEvent('click');

/** Errors a page's frames throw: one stops three's render loop for good. */
function frameErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (error) => errors.push(String(error)));
  return errors;
}

/**
 * Spec 0011 end to end, in mixed reality (the emulator) with the room's 2D page as the way
 * in: A speaks (Chromium's fake microphone plays `fixtures/speech-ja.wav`), then asks for a
 * picture; it is drawn by the real model (a little cost each run) and shows only in A's
 * gallery. A shares it: both see a panel 「A さんが共有」 and B can load the picture. B
 * deletes it after confirming: the panel goes for both, and A's gallery keeps the picture.
 * Neither scene throws while panels come and go.
 */
test('a picture is drawn for one user, shared into the room and deleted by the other', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const pair: Fixture = await signedInPair(browser, origins, target, Date.now().toString(36));
  const { a, b } = pair;
  try {
    await a.context.grantPermissions(['microphone'], { origin: origins.app });
    const since = Date.now();
    const roomId = await openTestRoom(pair);
    await b.page.goto(`${origins.app}/?room=${roomId}`);
    expect(await welcomedRoom(b.page)).toBe(roomId);
    const errorsOfA = frameErrors(a.page);
    const errorsOfB = frameErrors(b.page);
    await enterXR(a.page);
    await enterXR(b.page);

    await test.step('A has said something, and the room has logged it', async () => {
      await expect(status(b.page)).toContainText(new RegExp(`caption: ${a.name}: .*字幕`), {
        timeout: 20_000,
      });
      await expect
        .poll(() => roomUtterances(target, roomId, since).length, { timeout: 30_000 })
        .toBeGreaterThan(0);
    });

    await test.step('A’s picture is drawn and shows only in A’s gallery', async () => {
      await press(a.page.getByRole('button', { name: '画像', exact: true }));
      const slot = gallery(a.page).locator('[data-gallery-item]').first();
      await expect(slot).toHaveAttribute('data-status', 'done', { timeout: 150_000 });
      await expect(slot.locator('img')).toHaveAttribute('src', /^blob:/);
      await expect(gallery(b.page).locator('[data-gallery-item]')).toHaveCount(0);
    });

    await test.step('A shares it: both see the panel, and B can load the picture', async () => {
      await press(gallery(a.page).getByRole('button', { name: '共有' }).first());
      for (const page of [a.page, b.page]) {
        await expect(space(page).locator('[data-panel]')).toHaveCount(1);
        await expect(space(page)).toContainText(`${a.name}さんが共有`);
      }
      await expect(space(b.page).locator('img')).toHaveAttribute('src', /^blob:/);
    });

    await test.step('B deletes it after confirming; A’s gallery keeps the picture', async () => {
      await press(space(b.page).getByRole('button', { name: '削除' }));
      await press(b.page.getByRole('alertdialog').getByRole('button', { name: 'キャンセル' }));
      await expect(space(b.page).locator('[data-panel]')).toHaveCount(1);
      await press(space(b.page).getByRole('button', { name: '削除' }));
      await press(b.page.getByRole('alertdialog').getByRole('button', { name: '削除' }));
      for (const page of [a.page, b.page]) {
        await expect(space(page).locator('[data-panel]')).toHaveCount(0);
      }
      await expect(gallery(a.page).locator('[data-status="done"]')).toHaveCount(1);
    });

    await test.step('neither scene threw', async () => {
      await a.page.waitForTimeout(1000);
      expect(errorsOfA).toEqual([]);
      expect(errorsOfB).toEqual([]);
    });
  } finally {
    await closePair(pair);
  }
});
