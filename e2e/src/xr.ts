import { expect, type Page } from '@playwright/test';

/*
 * The XR emulator (IWER) that IWSDK's dev server injects on localhost. Only the local target
 * has it; a production build has no emulator. Positions are metres in the emulated headset's
 * space (+Y up, -Z forward).
 */

type Vec3 = { x: number; y: number; z: number };

/** The emulated device on the page, as IWER exposes it. */
type EmulatedDevice = {
  activeSession: unknown;
  position: { set(x: number, y: number, z: number): void; x: number; y: number; z: number };
};

/** Enters the immersive session the scene offers, through the emulator's 「Enter XR」. */
export async function enterXR(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Enter XR' }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { IWER_DEVICE?: EmulatedDevice }).IWER_DEVICE?.activeSession,
      ),
    )
    .toBeTruthy();
}

/** Puts the emulated headset at `at`. */
export async function setHeadPosition(page: Page, at: Vec3): Promise<void> {
  await page.evaluate(({ x, y, z }) => {
    const device = (window as unknown as { IWER_DEVICE?: EmulatedDevice }).IWER_DEVICE;
    if (device === undefined) throw new Error('no XR emulator on this page');
    device.position.set(x, y, z);
  }, at);
}

/** Where the emulated headset is. */
export async function headPosition(page: Page): Promise<Vec3> {
  return page.evaluate(() => {
    const device = (window as unknown as { IWER_DEVICE?: EmulatedDevice }).IWER_DEVICE;
    if (device === undefined) throw new Error('no XR emulator on this page');
    return { x: device.position.x, y: device.position.y, z: device.position.z };
  });
}
