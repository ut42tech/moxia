import { expect, test, type Page } from '@playwright/test';
import { localUtterances } from '../src/room-log';
import { welcomedRoom } from '../src/rooms';
import { originsFor, targetName } from '../src/target';
import { closePair, consoleErrors, signedInPair, type Fixture } from '../src/users';
import { enterXR } from '../src/xr';

const target = targetName(process.env);
const origins = originsFor(target);

test.afterEach(async ({}, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus && consoleErrors.length > 0) {
    await testInfo.attach('console errors', { body: consoleErrors.join('\n') });
  }
});

const status = (page: Page) => page.locator('pre', { hasText: 'space:' });

/**
 * Spec 0005 end to end: A's microphone plays a synthesized Japanese sentence
 * (`fixtures/speech-ja.wav`, Chromium's fake capture device, see playwright.config.ts), the
 * room transcribes it with the real model, and B sees the caption. Local only: it needs the
 * XR emulator, and the dev server needs a Deepgram key in services/room/.dev.vars.
 */
test('one user speaks, the other sees the caption, and the room logs it', async ({ browser }) => {
  test.skip(target !== 'local', 'the fake microphone and the XR emulator are local only');
  test.setTimeout(180_000);
  const pair: Fixture = await signedInPair(browser, origins, target, Date.now().toString(36));
  const { a, b } = pair;
  try {
    // Only A may use the microphone; B's is refused, as on a headset that said no.
    await a.context.grantPermissions(['microphone'], { origin: origins.app });
    await a.page.getByRole('button', { name: '新しいルーム' }).click();
    const roomId = await welcomedRoom(a.page);
    await b.page.goto(`${origins.app}/?room=${roomId}`);
    expect(await welcomedRoom(b.page)).toBe(roomId);
    await enterXR(a.page);
    await enterXR(b.page);

    await test.step('A’s microphone is on, B’s is unavailable', async () => {
      await expect(status(a.page)).toContainText('mic: on');
      await expect(status(b.page)).toContainText('mic: unavailable');
    });

    await test.step('B sees A’s caption, and A sees it too', async () => {
      await expect(status(b.page)).toContainText(new RegExp(`caption: ${a.name}: .*字幕`), {
        timeout: 20_000,
      });
      await expect(status(a.page)).toContainText(new RegExp(`caption: ${a.name}: .*字幕`));
    });

    await test.step('the room’s log has A’s utterance', async () => {
      await expect
        .poll(() =>
          localUtterances(roomId)
            .map((u) => u.text)
            .join('\n'),
        )
        .toContain('字幕');
      const [first] = localUtterances(roomId);
      expect(first?.started_at).toBeLessThanOrEqual(first?.ended_at ?? 0);
    });
  } finally {
    await closePair(pair);
  }
});
