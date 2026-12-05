import { createRequire } from 'node:module';
import { expect, type BrowserContext, type Page } from '@playwright/test';

/*
 * The XR emulator (IWER). IWSDK's dev server injects it on localhost; a production build has
 * none, so production tests inject the same runtime into their pages (`installEmulator`), as
 * the Immersive Web Emulator browser extension does. Positions are metres in the emulated
 * headset's space (+Y up, -Z forward).
 */

const IWER_SCRIPT = createRequire(import.meta.url).resolve('iwer/build/iwer.min.js');

/**
 * Makes every page in `context` an emulated Meta Quest 3, before the page's own scripts run,
 * and exposes it as `window.IWER_DEVICE` as IWSDK's dev server does. For production only:
 * locally IWSDK has already installed one.
 */
export async function installEmulator(context: BrowserContext): Promise<void> {
  await context.addInitScript({ path: IWER_SCRIPT });
  await context.addInitScript(() => {
    const { IWER } = window as unknown as {
      IWER: {
        XRDevice: new (config: unknown) => { installRuntime(options?: object): void };
        metaQuest3: unknown;
      };
    };
    const device = new IWER.XRDevice(IWER.metaQuest3);
    // Chromium has a WebXR implementation of its own (no device behind it); replace it.
    device.installRuntime({ forceInstall: true });
    (window as unknown as { IWER_DEVICE: unknown }).IWER_DEVICE = device;
  });
}

type Vec3 = { x: number; y: number; z: number };

/*
 * Driven through IWER's remote control (`IWER_DEVICE.remote.dispatch`), the API the IWSDK
 * CLI uses. It applies changes in step with frames and takes the device out of the DevUI's
 * manual mode; a plain `IWER_DEVICE.position.set` is overwritten by the DevUI on its next
 * frame. Positions are in the XR origin's space.
 */
async function dispatch(page: Page, method: string, params: object = {}): Promise<unknown> {
  return page.evaluate(
    async ({ method, params }) => {
      const device = (
        window as unknown as {
          IWER_DEVICE?: { remote: { dispatch(m: string, p: object): Promise<unknown> } };
        }
      ).IWER_DEVICE;
      if (device === undefined) throw new Error('no XR emulator on this page');
      return device.remote.dispatch(method, params);
    },
    { method, params },
  );
}

const statusBox = (page: Page) => page.locator('pre', { hasText: 'space:' });

/** Enters the immersive session the scene offers, and waits until the scene has adopted it. */
export async function enterXR(page: Page): Promise<void> {
  await dispatch(page, 'accept_session');
  await expect(statusBox(page)).not.toContainText('space: not in mixed reality');
}

/** Enters mixed reality with the room page's own button (spec 0006), not the browser's offer. */
export async function enterXRWithButton(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'MRに入る' }).click();
  await expect(statusBox(page)).not.toContainText('space: not in mixed reality');
}

/** Ends the immersive session; the page stays in the room. */
export async function exitXR(page: Page): Promise<void> {
  await dispatch(page, 'end_session');
  await expect(statusBox(page)).toContainText('space: not in mixed reality');
}

/** Puts the emulated headset at `at`. */
export async function setHeadPosition(page: Page, at: Vec3): Promise<void> {
  await dispatch(page, 'set_transform', { device: 'headset', position: at });
}

/** Where the emulated headset is. */
export async function headPosition(page: Page): Promise<Vec3> {
  const { position } = (await dispatch(page, 'get_transform', { device: 'headset' })) as {
    position: Vec3;
  };
  return position;
}

/**
 * Where IWSDK's grab pointer sits relative to the controller's pose that `set_transform`
 * places (IWER's Quest 3 right controller, `gripOffsetMatrix`): about 5 cm back, 1.6 cm down.
 * Subtract it to put the grab on a point; the controller here keeps its default orientation.
 */
export const RIGHT_GRIP_OFFSET = { x: 0.004, y: -0.016, z: 0.05 };

/** The controller pose that puts the right controller's grip at `grip`. */
export function rightControllerForGrip(grip: Vec3): Vec3 {
  return {
    x: grip.x - RIGHT_GRIP_OFFSET.x,
    y: grip.y - RIGHT_GRIP_OFFSET.y,
    z: grip.z - RIGHT_GRIP_OFFSET.z,
  };
}

/** Moves the right controller to `at` and holds its squeeze button (a proximity grab). */
export async function grabWithRightController(page: Page, at: Vec3): Promise<void> {
  await dispatch(page, 'set_transform', { device: 'controller-right', position: at });
  await dispatch(page, 'set_gamepad_state', {
    device: 'controller-right',
    buttons: [{ index: 1, value: 1 }],
  });
}

/** Moves the right controller to `to`, keeping whatever it holds. */
export async function moveRightController(page: Page, to: Vec3): Promise<void> {
  await dispatch(page, 'set_transform', { device: 'controller-right', position: to });
}

/** Lets go of the right controller's squeeze button. */
export async function releaseRightController(page: Page): Promise<void> {
  await dispatch(page, 'set_gamepad_state', {
    device: 'controller-right',
    buttons: [{ index: 1, value: 0 }],
  });
}

/**
 * Holds the left controller below and in front of the head with its palm side toward the
 * head, so the hand panel shows (spec 0008). The right controller's ray, pointing ahead,
 * then crosses the panel. A turn of -90° about +Y points the grip's +X (out of the palm) at
 * the head.
 */
export async function showLeftPalm(page: Page): Promise<void> {
  await dispatch(page, 'set_transform', {
    device: 'controller-left',
    position: { x: 0, y: 1.4, z: -0.35 },
    orientation: { x: 0, y: -Math.SQRT1_2, z: 0, w: Math.SQRT1_2 },
  });
}

/** The summary window's centre and size from the page's status text, or null while hidden. */
export async function summaryWindow(
  page: Page,
): Promise<{ position: Vec3; widthM: number; heightM: number } | null> {
  const text = (await statusBox(page).textContent()) ?? '';
  if (/summary window: hidden/.test(text)) return null;
  const match = /summary window: \((-?[\d.]+), (-?[\d.]+), (-?[\d.]+)\) ([\d.]+)×([\d.]+)/.exec(
    text,
  );
  if (match === null) throw new Error('no summary window line in the status');
  const [x, y, z, w, h] = match.slice(1).map(Number) as [number, number, number, number, number];
  return { position: { x, y, z }, widthM: w, heightM: h };
}

/**
 * Presses a window's part with the right controller's tip (the touch pointer): from `front`
 * (in front of the part, toward the user) to `behind` (just past its surface), then back.
 */
export async function touchWithRightController(
  page: Page,
  front: Vec3,
  behind: Vec3,
): Promise<void> {
  const move = (position: Vec3) =>
    dispatch(page, 'set_transform', { device: 'controller-right', position });
  await move(front);
  await page.waitForTimeout(200);
  await move(behind);
  await page.waitForTimeout(50);
  // Back out in steps, as a finger does: something that follows the tip (as a grab would)
  // keeps up and is never left. The first step already leaves the surface, so a press ends
  // within IWSDK's 800 ms from press to release for a touch click (emulator commands are slow).
  const steps = 4;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await move({
      x: behind.x + (front.x - behind.x) * t,
      y: behind.y + (front.y - behind.y) * t,
      z: behind.z + (front.z - behind.z) * t,
    });
  }
}
