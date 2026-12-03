import { expect, test } from '@playwright/test';
import { welcomedRoom } from '../src/rooms';
import { originsFor, targetName } from '../src/target';
import { closePair, signedInPair } from '../src/users';
import { enterXR, enterXRWithButton, exitXR, headPosition, setHeadPosition } from '../src/xr';

const target = targetName(process.env);

/**
 * The XR emulator works in a room, so later tests can move users' headsets. Local only: a
 * production build has no emulator.
 */
test('the emulator enters mixed reality in a room and moves the headset', async ({ browser }) => {
  test.skip(target !== 'local', 'the XR emulator exists only on the local dev server');
  const pair = await signedInPair(browser, originsFor(target), target, Date.now().toString(36));
  try {
    const { page } = pair.a;
    await page.getByRole('button', { name: '新しいルーム' }).click();
    await welcomedRoom(page);
    await enterXR(page);
    // Spec 0007: the emulator's room gives depth, and the status says so.
    await expect(page.locator('pre', { hasText: 'space:' })).toContainText('depth: on');
    await setHeadPosition(page, { x: 1, y: 1.5, z: -0.5 });
    expect(await headPosition(page)).toEqual({ x: 1, y: 1.5, z: -0.5 });
  } finally {
    await closePair(pair);
  }
});

/**
 * Spec 0006: the room page's own button enters mixed reality, as a home-screen shortcut
 * (no address bar, so no browser button) needs, and enters again after leaving.
 */
test('the page button enters mixed reality and re-enters after exiting', async ({ browser }) => {
  test.skip(target !== 'local', 'the XR emulator exists only on the local dev server');
  const pair = await signedInPair(browser, originsFor(target), target, Date.now().toString(36));
  try {
    const { page } = pair.a;
    await page.getByRole('button', { name: '新しいルーム' }).click();
    await welcomedRoom(page);
    await enterXRWithButton(page);
    await expect(page.getByRole('button', { name: 'MRに入る' })).toBeHidden();
    await exitXR(page);
    await enterXRWithButton(page);
  } finally {
    await closePair(pair);
  }
});
