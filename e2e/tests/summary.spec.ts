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
  palmButton,
  releaseRightController,
  setLeftController,
  touchWithRightController,
  userWindow,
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
 * The user window by hand (spec 0010): in mixed reality, with no rays, the window is there in
 * front of the user; a controller's tip presses the menu, a squeeze on the bar under the
 * window moves it (the window's face does not), a squeeze on the arc outside its bottom-right
 * corner resizes it, which changes the HTML content's width, a tip on the text or the title
 * moves nothing. Walking away leaves the window where it is; the button on the left palm
 * brings it back in front of the user's chest. Positions come from the page's status line
 * (the window's centre, size and page, and the palm's button); the window faces the user.
 */
test('the user window is used by hand', async ({ browser }) => {
  test.setTimeout(180_000);
  const pair: Fixture = await signedInPair(browser, origins, target, Date.now().toString(36));
  const { a } = pair;
  const errors: string[] = [];
  a.page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  a.page.on('pageerror', (error) => errors.push(String(error)));
  const shown = async () => {
    const window = await userWindow(a.page);
    expect(window).not.toBeNull();
    return window!;
  };
  // One UIKit unit is 1/1200 m (window.uikitml): 16 px padding, a 150 px menu (wide window)
  // of 48 px items 6 px apart, then 12 px to the page with its 40 px header. The bar is
  // centred 36 px below the window; the resize arc is 13 px out from the bottom-right corner
  // (diagonally, beyond the rounded corner).
  const px = (n: number) => n / 1200;
  const below = (heightM: number) => -heightM / 2 - px(36);
  const left = (widthM: number, fromLeftPx: number) => -widthM / 2 + px(fromLeftPx);
  const top = (heightM: number, fromTopPx: number) => heightM / 2 - px(fromTopPx);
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
  /**
   * Taps the point `right`, `up` from the window's centre with the tip: in to 1 cm in front
   * of it (inside IWSDK's 2 cm press distance) and straight back. A tap, not a slow press:
   * each emulator command takes about 0.6 s here, and IWSDK counts a click only within
   * 0.8 s of the press.
   */
  const press = async (right: number, up: number) => {
    const front = await pointOn(right, up, 0.05);
    await moveRightController(a.page, front);
    await a.page.waitForTimeout(200);
    await moveRightController(a.page, await pointOn(right, up, 0.01));
    await moveRightController(a.page, front);
  };
  /** Presses slowly, backing out in steps as a finger does (what follows the tip keeps up). */
  const pressSlowly = async (right: number, up: number) =>
    touchWithRightController(
      a.page,
      await pointOn(right, up, 0.05),
      await pointOn(right, up, 0.01),
    );
  const stays = async (before: { position: { x: number; y: number; z: number } }) => {
    await a.page.waitForTimeout(300);
    const after = await shown();
    expect(Math.abs(after.position.x - before.position.x)).toBeLessThan(0.02);
    expect(Math.abs(after.position.y - before.position.y)).toBeLessThan(0.02);
    expect(Math.abs(after.position.z - before.position.z)).toBeLessThan(0.02);
  };
  /** How far the window's centre is from the head, in metres. */
  const distanceToHead = async () => {
    const { position: c } = await shown();
    const h = await headPosition(a.page);
    return Math.hypot(c.x - h.x, c.y - h.y, c.z - h.z);
  };
  try {
    await openTestRoom(pair);
    // Outside mixed reality the window is not there until a summary is asked.
    await expect(status(a.page)).toContainText('window: hidden');
    await enterXR(a.page);
    await setHeadPosition(a.page, { x: 0, y: 1.6, z: 1 });

    await test.step('entering mixed reality shows the window, on the Summary page', async () => {
      await expect.poll(async () => (await userWindow(a.page))?.page).toBe('summary');
    });

    await test.step('walking away leaves it where it is', async () => {
      const before = await shown();
      await setHeadPosition(a.page, { x: 0.8, y: 1.6, z: 1 });
      await a.page.waitForTimeout(1500);
      await stays(before);
      expect(await distanceToHead()).toBeGreaterThan(0.7);
    });

    await test.step('the palm button brings it in front of the chest', async () => {
      const before = await shown();
      const head = await headPosition(a.page);
      // The left hand 40 cm ahead and 20 cm down, palm toward the face: the button shows.
      await setLeftController(a.page, { x: head.x, y: head.y - 0.2, z: head.z - 0.4 }, -90);
      await expect.poll(() => palmButton(a.page)).not.toBeNull();
      const button = (await palmButton(a.page))!;
      const toHead = {
        x: head.x - button.x,
        y: head.y - button.y,
        z: head.z - button.z,
      };
      const length = Math.hypot(toHead.x, toHead.y, toHead.z);
      const along = (d: number) => ({
        x: button.x + (toHead.x / length) * d,
        y: button.y + (toHead.y / length) * d,
        z: button.z + (toHead.z / length) * d,
      });
      await expect(async () => {
        await touchWithRightController(a.page, along(0.05), along(-0.01));
        await expect.poll(distanceToHead, { timeout: 2000 }).toBeLessThan(0.7);
      }).toPass({ timeout: 30_000 });
      const after = await shown();
      // Below the eye line (its top edge 10 cm under the eyes), with size and page kept.
      expect(after.position.y + after.heightM / 2).toBeLessThan(head.y - 0.05);
      expect(after.widthM).toBeCloseTo(before.widthM, 2);
      expect(after.page).toBe(before.page);
      // The palm turned away hides the button.
      await setLeftController(a.page, { x: head.x, y: head.y - 0.2, z: head.z - 0.4 }, 90);
      await expect.poll(() => palmButton(a.page)).toBeNull();
    });

    await test.step('the menu shows a page', async () => {
      const { widthM, heightM } = await shown();
      /** Taps a menu item until its page shows: the emulator is sometimes too slow for a tap. */
      const choose = async (fromTopPx: number, page: string) =>
        expect(async () => {
          await press(left(widthM, 16 + 75), top(heightM, fromTopPx));
          await expect.poll(async () => (await shown()).page, { timeout: 2000 }).toBe(page);
        }).toPass({ timeout: 30_000 });
      // The fourth item (Status) is 16 + 3 × (48 + 6) + 24 px from the top; the first, 16 + 24.
      await choose(16 + 162 + 24, 'status');
      await choose(16 + 24, 'summary');
    });

    await test.step('grabbing its face does not move it', async () => {
      const before = await shown();
      const at = rightControllerForGrip(await pointOn(before.widthM / 2 - 0.08, -0.05, 0.01));
      await grabWithRightController(a.page, at);
      await moveRightController(a.page, { ...at, x: at.x + 0.2 });
      await releaseRightController(a.page);
      await stays(before);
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
      const x = before.widthM / 2 - 0.12;
      const front = await pointOn(x, -0.03, 0.05);
      const on = await pointOn(x, -0.03, -0.01);
      await moveRightController(a.page, front);
      await a.page.waitForTimeout(200);
      await moveRightController(a.page, on);
      for (let i = 1; i <= 4; i++) {
        await moveRightController(a.page, { ...on, y: on.y - 0.02 * i });
      }
      await moveRightController(a.page, { ...front, y: on.y - 0.08 });
      await stays(before);
    });

    await test.step('a finger on the title leaves the window alone', async () => {
      const before = await shown();
      // The title starts 16 + 150 + 12 px from the left, in the 40 px header.
      await pressSlowly(left(before.widthM, 16 + 150 + 12 + 30), top(before.heightM, 16 + 20));
      await stays(before);
      expect((await shown()).page).toBe('summary');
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

    expect(errors).toEqual([]);
  } finally {
    await closePair(pair);
  }
});
