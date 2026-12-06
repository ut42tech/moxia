import { expect, test, type Page } from '@playwright/test';
import { roomUtterances } from '../src/room-log';
import { welcomedRoom } from '../src/rooms';
import { originsFor, targetName } from '../src/target';
import { closePair, consoleErrors, openTestRoom, signedInPair, type Fixture } from '../src/users';
import {
  enterXR,
  grabWithRightController,
  headPosition,
  moveRightController,
  releaseRightController,
  rightControllerForGrip,
  userWindow,
  type Vec3,
} from '../src/xr';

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

type PanelLine = {
  position: Vec3;
  delete: Vec3;
  confirmDelete: Vec3;
  cancel: Vec3;
  bar: Vec3;
  resize: Vec3;
  width: number;
  asking: boolean;
};

/** The shared panels a page shows in mixed reality, from its status text (spec 0011). */
async function panelsIn(page: Page): Promise<PanelLine[]> {
  const text = (await status(page).textContent()) ?? '';
  const v = String.raw`\((-?[\d.]+), (-?[\d.]+), (-?[\d.]+)\)`;
  const line = new RegExp(
    String.raw`^panel: \S+ ${v} delete ${v} confirm-delete ${v} cancel ${v} bar ${v} resize ${v} width ([\d.]+) asking (yes|no)`,
    'gm',
  );
  return [...text.matchAll(line)].map((m) => {
    const n = m.slice(1, 20).map(Number);
    const at = (i: number): Vec3 => ({ x: n[i]!, y: n[i + 1]!, z: n[i + 2]! });
    return {
      position: at(0),
      delete: at(3),
      confirmDelete: at(6),
      cancel: at(9),
      bar: at(12),
      resize: at(15),
      width: n[18]!,
      asking: m[20] === 'yes',
    };
  });
}

/**
 * Taps `at` on a panel with the right controller's tip: in to 1 cm in front of it (toward the
 * head; panels face whoever placed or moved them) and straight back, quickly, as the user
 * window's test does.
 */
async function tap(page: Page, at: Vec3): Promise<void> {
  const head = await headPosition(page);
  const length = Math.hypot(head.x - at.x, head.z - at.z) || 1;
  const toward = (d: number): Vec3 => ({
    x: at.x + ((head.x - at.x) / length) * d,
    y: at.y,
    z: at.z + ((head.z - at.z) / length) * d,
  });
  await moveRightController(page, toward(0.05));
  await page.waitForTimeout(200);
  await moveRightController(page, toward(0.01));
  await moveRightController(page, toward(0.05));
}

/**
 * The window's gallery line: its page label, its Share buttons' centres and, while it asks,
 * the share confirmation's Share and Cancel.
 */
async function galleryIn(
  page: Page,
): Promise<{ label: string; shares: Vec3[]; yes: Vec3 | null; no: Vec3 | null } | null> {
  const text = (await status(page).textContent()) ?? '';
  const line = /^gallery: (\S+)(.*)$/m.exec(text);
  if (line === null) return null;
  const point = (m: RegExpMatchArray) => ({ x: Number(m[1]), y: Number(m[2]), z: Number(m[3]) });
  const xyz = '\\((-?[\\d.]+), (-?[\\d.]+), (-?[\\d.]+)\\)';
  const shares = [...line[2]!.matchAll(new RegExp(`share-\\d+ ${xyz}`, 'g'))].map(point);
  const yes = new RegExp(`share-yes ${xyz}`).exec(line[2]!);
  const no = new RegExp(`share-no ${xyz}`).exec(line[2]!);
  return {
    label: line[1]!,
    shares,
    yes: yes === null ? null : point(yes),
    no: no === null ? null : point(no),
  };
}

/**
 * Taps the user window's menu item `index` (0 Summary, 1 Captions, 2 Images, 3 Status): one
 * UIKit unit is 1/1200 m, items are 48 px tall and 6 px apart below 16 px of padding, and the
 * menu's labels start 16 + 75 px from the window's left (see summary.spec.ts).
 */
async function tapMenu(page: Page, index: number): Promise<void> {
  const window = await userWindow(page);
  if (window === null) throw new Error('no user window');
  const px = (n: number) => n / 1200;
  const right = -window.widthM / 2 + px(16 + 75);
  const up = window.heightM / 2 - px(16 + index * 54 + 24);
  const head = await headPosition(page);
  const c = window.position;
  const yaw = Math.atan2(head.x - c.x, head.z - c.z);
  await tap(page, {
    x: c.x + right * Math.cos(yaw),
    y: c.y + up,
    z: c.z - right * Math.sin(yaw),
  });
}

const onePanel = async (page: Page): Promise<PanelLine> => {
  let found: PanelLine | undefined;
  await expect
    .poll(async () => {
      found = (await panelsIn(page))[0];
      return found !== undefined;
    })
    .toBe(true);
  return found!;
};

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
    let imageId = '';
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
      // The account may keep pictures from earlier runs, so follow this drawing by its id.
      const pending = gallery(a.page).locator('[data-status="pending"]').first();
      await expect(pending).toHaveAttribute('data-image-id', /.+/, { timeout: 20_000 });
      imageId = (await pending.getAttribute('data-image-id')) ?? '';
      const slot = gallery(a.page).locator(`[data-image-id="${imageId}"]`);
      await expect(slot).toHaveAttribute('data-status', 'done', { timeout: 150_000 });
      await expect(slot.locator('img')).toHaveAttribute('src', /^blob:/);
      await expect(gallery(b.page).locator('[data-gallery-item]')).toHaveCount(0);
    });

    await test.step('in mixed reality A opens Images in the window and shares it from there', async () => {
      await expect(async () => {
        await tapMenu(a.page, 2);
        await expect
          .poll(async () => (await userWindow(a.page))?.page, { timeout: 2000 })
          .toBe('images');
      }).toPass({ timeout: 30_000 });
      let share: Vec3 | undefined;
      await expect
        .poll(async () => {
          share = (await galleryIn(a.page))?.shares[0];
          return share !== undefined;
        })
        .toBe(true);
      // Share asks first (spec 0011 Behavior 6); Cancel shares nothing.
      const asked = async () => {
        let answer: { yes: Vec3; no: Vec3 } | null = null;
        await expect(async () => {
          await tap(a.page, share!);
          await expect
            .poll(
              async () => {
                const g = await galleryIn(a.page);
                answer = g?.yes && g.no ? { yes: g.yes, no: g.no } : null;
                return answer !== null;
              },
              { timeout: 2000 },
            )
            .toBe(true);
        }).toPass({ timeout: 30_000 });
        return answer!;
      };
      const first = await asked();
      await expect(async () => {
        await tap(a.page, first.no);
        await expect
          .poll(async () => (await galleryIn(a.page))?.yes ?? null, { timeout: 2000 })
          .toBeNull();
      }).toPass({ timeout: 30_000 });
      await expect(space(a.page).locator('[data-panel]')).toHaveCount(0);
      const second = await asked();
      await expect(async () => {
        await tap(a.page, second.yes);
        await expect(space(a.page).locator('[data-panel]')).toHaveCount(1, { timeout: 2000 });
      }).toPass({ timeout: 30_000 });
    });

    await test.step('both see the panel, and B can load the picture', async () => {
      for (const page of [a.page, b.page]) {
        await expect(space(page).locator('[data-panel]')).toHaveCount(1);
        await expect(space(page)).toContainText(`${a.name}さんが共有`);
      }
      await expect(space(b.page).locator('img')).toHaveAttribute('src', /^blob:/);
    });

    await test.step('in mixed reality, Delete asks first, and Cancel keeps the panel', async () => {
      const panel = await onePanel(a.page);
      expect(panel.asking).toBe(false);
      await expect(async () => {
        await tap(a.page, panel.delete);
        await expect
          .poll(async () => (await onePanel(a.page)).asking, { timeout: 2000 })
          .toBe(true);
      }).toPass({ timeout: 30_000 });
      const asking = await onePanel(a.page);
      await expect(async () => {
        await tap(a.page, asking.cancel);
        await expect
          .poll(async () => (await onePanel(a.page)).asking, { timeout: 2000 })
          .toBe(false);
      }).toPass({ timeout: 30_000 });
      await expect(space(b.page).locator('[data-panel]')).toHaveCount(1);
    });

    await test.step('A moves it by its bar, and B sees it move', async () => {
      const before = await onePanel(a.page);
      const atB = await onePanel(b.page);
      const at = rightControllerForGrip(before.bar);
      // Held as a person holds it: the room names the holder before the moves count, and
      // a release before that answer hands the panel back where the room has it.
      await grabWithRightController(a.page, at);
      await a.page.waitForTimeout(800);
      await moveRightController(a.page, { ...at, y: at.y + 0.2 });
      await a.page.waitForTimeout(500);
      await releaseRightController(a.page);
      await expect
        .poll(async () => (await onePanel(a.page)).position.y - before.position.y)
        .toBeGreaterThan(0.15);
      await expect
        .poll(async () => (await onePanel(b.page)).position.y - atB.position.y)
        .toBeGreaterThan(0.15);
    });

    await test.step('A widens it by its corner, and B sees it wider', async () => {
      const before = await onePanel(a.page);
      expect(before.width).toBeCloseTo(0.6);
      const at = rightControllerForGrip(before.resize);
      await grabWithRightController(a.page, at);
      await a.page.waitForTimeout(800);
      // The panel faces A, who stands on its +z side: its right is +x.
      await moveRightController(a.page, { ...at, x: at.x + 0.2 });
      await a.page.waitForTimeout(500);
      await releaseRightController(a.page);
      await expect.poll(async () => (await onePanel(a.page)).width).toBeGreaterThan(0.7);
      await expect.poll(async () => (await onePanel(b.page)).width).toBeGreaterThan(0.7);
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
      await expect(gallery(a.page).locator(`[data-image-id="${imageId}"]`)).toHaveAttribute(
        'data-status',
        'done',
      );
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
