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

export type Vec3 = { x: number; y: number; z: number };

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
  // A hand reaches a part before it squeezes: a few frames for the pointers to settle on it
  // (a part next to touchable text turns touch off only once the grab pointer is on it).
  await page.waitForTimeout(200);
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
 * The user window's centre, size and page from the page's status text (spec 0010), or null
 * while hidden.
 */
export async function userWindow(
  page: Page,
): Promise<{ position: Vec3; widthM: number; heightM: number; page: string } | null> {
  const text = (await statusBox(page).textContent()) ?? '';
  if (/^window: hidden/m.test(text)) return null;
  const match = /^window: \((-?[\d.]+), (-?[\d.]+), (-?[\d.]+)\) ([\d.]+)×([\d.]+) (\w+)/m.exec(
    text,
  );
  if (match === null) throw new Error('no window line in the status');
  const [x, y, z, w, h] = match.slice(1, 6).map(Number) as [number, number, number, number, number];
  return { position: { x, y, z }, widthM: w, heightM: h, page: match[6]! };
}

/** The palm's button's centre from the page's status text (spec 0010), or null while hidden. */
export async function palmButton(page: Page): Promise<Vec3 | null> {
  const text = (await statusBox(page).textContent()) ?? '';
  if (/^palm button: hidden/m.test(text)) return null;
  const match = /^palm button: \((-?[\d.]+), (-?[\d.]+), (-?[\d.]+)\)/m.exec(text);
  if (match === null) throw new Error('no palm button line in the status');
  const [x, y, z] = match.slice(1, 4).map(Number) as [number, number, number];
  return { x, y, z };
}

/**
 * Puts the left controller at `at`, turned `yawDeg` about the vertical. Its grip's +X is out
 * of the palm: at -90° the palm faces +Z (toward a head looking down -Z), at 90° away.
 */
export async function setLeftController(page: Page, at: Vec3, yawDeg: number): Promise<void> {
  const half = (yawDeg * Math.PI) / 360;
  await dispatch(page, 'set_transform', {
    device: 'controller-left',
    position: at,
    orientation: { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) },
  });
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
