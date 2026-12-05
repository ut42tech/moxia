import { expect, test, type Page } from '@playwright/test';
import { welcomedRoom } from '../src/rooms';
import { originsFor, targetName } from '../src/target';
import { closePair, consoleErrors, openTestRoom, signedInPair, type Fixture } from '../src/users';
import {
  enterXR,
  grabWithRightController,
  headPosition,
  rightControllerForGrip,
  setHeadPosition,
  moveRightController,
  releaseRightController,
  summaryWindow,
  touchWithRightController,
} from '../src/xr';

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

/**
 * The summary window by hand (design 2026-12-05): in mixed reality, with no rays, a squeeze
 * on the bar under the window moves it (the window's face does not), a squeeze on the arc
 * outside its bottom-right corner resizes it, which changes the HTML content's width, a tip
 * dragging the text leaves the window where it is, and a tip presses ✕ beside the bar.
 * Positions come from the page's status line (the window's centre and size); the window
 * faces the user.
 */
test('the summary window is closed, moved and resized by hand', async ({ browser }) => {
  test.setTimeout(120_000);
  const pair: Fixture = await signedInPair(browser, origins, target, Date.now().toString(36));
  const { a } = pair;
  const errors: string[] = [];
  a.page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  a.page.on('pageerror', (error) => errors.push(String(error)));
  const ask = async () => {
    await a.page.getByRole('button', { name: '要約', exact: true }).click();
    await expect(status(a.page)).toContainText('summary window: (');
  };
  const shown = async () => {
    const window = await summaryWindow(a.page);
    expect(window).not.toBeNull();
    return window!;
  };
  // One UIKit unit is 1/1200 m (summary.uikitml). The bar and ✕ are centred 36 px below the
  // window, the bar in the middle and ✕ 118 px right of it; the resize arc is 13 px out from
  // the bottom-right corner (diagonally, beyond the rounded corner).
  const px = (n: number) => n / 1200;
  const below = (heightM: number) => -heightM / 2 - px(36);
  /**
   * A point on the window, `right` and `up` metres from its centre and `out` toward the user:
   * the window turns about the vertical to face the head, so its axes follow from where it is.
   */
  const pointOn = async (right: number, up: number, out: number) => {
    const { position: c } = await shown();
    const head = await headPosition(a.page);
    const yaw = Math.atan2(head.x - c.x, head.z - c.z);
    return {
      x: c.x + right * Math.cos(yaw) + out * Math.sin(yaw),
      y: c.y + up,
      z: c.z - right * Math.sin(yaw) + out * Math.cos(yaw),
    };
  };
  try {
    await openTestRoom(pair);
    // The 2D page's button: an emulated session is not granted html-in-canvas.
    await ask();
    await enterXR(a.page);
    // The window was placed in front of the page's camera, 1 m behind the session's origin;
    // the head goes there, so the window is in front of it.
    await setHeadPosition(a.page, { x: 0, y: 1.6, z: 1 });

    await test.step('grabbing its face does not move it', async () => {
      const before = await shown();
      const at = rightControllerForGrip(await pointOn(-before.widthM / 2 + 0.05, 0, 0.01));
      await grabWithRightController(a.page, at);
      await moveRightController(a.page, { ...at, x: at.x + 0.2 });
      await releaseRightController(a.page);
      await a.page.waitForTimeout(300);
      expect(Math.abs((await shown()).position.x - before.position.x)).toBeLessThan(0.02);
    });

    await test.step('the bar under it moves it', async () => {
      const before = await shown();
      const at = rightControllerForGrip(await pointOn(0, below(before.heightM), 0.01));
      await grabWithRightController(a.page, at);
      await moveRightController(a.page, { ...at, x: at.x + 0.2 });
      await releaseRightController(a.page);
      await expect
        .poll(async () => (await shown()).position.x - before.position.x)
        .toBeGreaterThan(0.15);
    });

    await test.step('a finger dragging the text leaves the window where it is', async () => {
      const before = await shown();
      const front = await pointOn(0, 0, 0.05);
      const on = await pointOn(0, 0, -0.01);
      await moveRightController(a.page, front);
      await a.page.waitForTimeout(200);
      await moveRightController(a.page, on);
      for (let i = 1; i <= 4; i++) {
        await moveRightController(a.page, { ...on, y: on.y - 0.02 * i });
      }
      await moveRightController(a.page, { ...front, y: on.y - 0.08 });
      await a.page.waitForTimeout(300);
      const after = await shown();
      expect(Math.abs(after.position.y - before.position.y)).toBeLessThan(0.02);
      expect(Math.abs(after.position.x - before.position.x)).toBeLessThan(0.02);
    });

    await test.step('the arc outside the bottom-right corner resizes it, and the HTML reflows', async () => {
      const before = await shown();
      const content = a.page.locator('[data-html-panel-content]');
      const widthBefore = await content.evaluate((e) => (e as HTMLElement).offsetWidth);
      const at = rightControllerForGrip(
        await pointOn(before.widthM / 2 + px(13), -before.heightM / 2 - px(13), 0.01),
      );
      await grabWithRightController(a.page, at);
      await moveRightController(a.page, { ...at, x: at.x + 0.1 });
      await releaseRightController(a.page);
      await expect.poll(async () => (await shown()).widthM).toBeCloseTo(before.widthM + 0.1, 1);
      // The HTML grows by the window's growth, at 1200 CSS px per metre (the status rounds
      // to centimetres: 12 px).
      const grown = ((await shown()).widthM - before.widthM) * 1200;
      await expect
        .poll(async () =>
          Math.abs(
            (await content.evaluate((e) => (e as HTMLElement).offsetWidth)) - widthBefore - grown,
          ),
        )
        .toBeLessThanOrEqual(12);
    });

    await test.step('a finger on the blank left of the bar leaves the window alone', async () => {
      const before = await shown();
      // The spacer that keeps the bar centred mirrors ✕, 118 px left of the middle.
      const front = await pointOn(-px(118), below(before.heightM), 0.05);
      const behind = await pointOn(-px(118), below(before.heightM), -0.01);
      await touchWithRightController(a.page, front, behind);
      await a.page.waitForTimeout(300);
      const after = await shown();
      expect(Math.abs(after.position.x - before.position.x)).toBeLessThan(0.02);
      expect(Math.abs(after.position.z - before.position.z)).toBeLessThan(0.02);
    });

    // Last: an emulated session cannot ask again (it is not granted html-in-canvas).
    await test.step('✕ closes it', async () => {
      const { heightM } = await shown();
      const front = await pointOn(px(118), below(heightM), 0.05);
      const behind = await pointOn(px(118), below(heightM), -0.01);
      await touchWithRightController(a.page, front, behind);
      await expect(status(a.page)).toContainText('summary window: hidden');
    });

    expect(errors).toEqual([]);
  } finally {
    await closePair(pair);
  }
});
