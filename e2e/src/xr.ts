import { expect, type Page } from '@playwright/test';

/*
 * The XR emulator (IWER) that IWSDK's dev server injects on localhost. Only the local target
 * has it; a production build has no emulator. Positions are metres in the emulated headset's
 * space (+Y up, -Z forward).
 */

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
