import { expect, test, type Page } from '@playwright/test';
import { welcomedRoom } from '../src/rooms';
import { originsFor, targetName } from '../src/target';
import { closePair, consoleErrors, signedInPair, type Fixture } from '../src/users';
import {
  enterXR,
  exitXR,
  grabWithRightController,
  moveRightController,
  releaseRightController,
  setHeadPosition,
} from '../src/xr';

const target = targetName(process.env);
const origins = originsFor(target);

test.afterEach(async ({}, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus && consoleErrors.length > 0) {
    await testInfo.attach('console errors', { body: consoleErrors.join('\n') });
  }
});

const status = (page: Page) => page.locator('pre', { hasText: 'space:' });

/**
 * Spec 0001 on the path the emulator can run: no shared space, so both clients are not
 * co-located, and still see each other and the shared object (behavior 8). Local only.
 */
test('two users in one room see each other’s heads and the test object', async ({ browser }) => {
  test.skip(target !== 'local', 'the XR emulator exists only on the local dev server');
  // Two sign-ins and two emulated sessions take longer than the default 90 s.
  test.setTimeout(180_000);
  const pair: Fixture = await signedInPair(browser, origins, target, Date.now().toString(36));
  const { a, b } = pair;
  try {
    await test.step('both join one room and enter mixed reality, not co-located', async () => {
      await a.page.getByRole('button', { name: '新しいルーム' }).click();
      const roomId = await welcomedRoom(a.page);
      await b.page.goto(`${origins.app}/?room=${roomId}`);
      expect(await welcomedRoom(b.page)).toBe(roomId);
      await enterXR(a.page);
      await enterXR(b.page);
      for (const page of [a.page, b.page]) {
        await expect(status(page)).toContainText('space: 同じ場所にいません (-)');
      }
    });

    await test.step('B sees A’s head where A’s headset is', async () => {
      await setHeadPosition(a.page, { x: 1, y: 1.5, z: -0.5 });
      await expect(status(b.page)).toContainText(`head: ${a.name} (1.00, 1.50, -0.50)`);
    });

    await test.step('after exiting and re-entering, B sees A’s head again without a reload', async () => {
      await exitXR(b.page);
      await enterXR(b.page);
      await setHeadPosition(a.page, { x: -1, y: 1.4, z: -0.2 });
      await expect(status(b.page)).toContainText(`head: ${a.name} (-1.00, 1.40, -0.20)`);
    });

    await test.step('B sees the object move while A holds it, and freed when A lets go', async () => {
      await expect(status(b.page)).toContainText('object: (0.00, 1.00, -1.00) free');
      await grabWithRightController(a.page, { x: 0, y: 1, z: -1 });
      await expect(status(b.page)).toContainText(`held by ${a.name}`);
      await moveRightController(a.page, { x: 0.3, y: 1.2, z: -0.8 });
      await expect(status(b.page)).toContainText(`object: (0.30, 1.20, -0.80) held by ${a.name}`);
      await releaseRightController(a.page);
      await expect(status(b.page)).toContainText('object: (0.30, 1.20, -0.80) free');
    });
  } finally {
    await closePair(pair);
  }
});
