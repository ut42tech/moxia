import { expect, test, type Page } from '@playwright/test';
import { roomUtterances } from '../src/room-log';
import { welcomedRoom } from '../src/rooms';
import { originsFor, targetName } from '../src/target';
import { closePair, consoleErrors, openTestRoom, signedInPair, type Fixture } from '../src/users';
import { enterXR, showLeftPalm } from '../src/xr';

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
 * room transcribes it with the real model (Deepgram), and B sees the caption. Locally the dev
 * server needs a Deepgram key in services/room/.dev.vars; in production the log is read with
 * the Cloudflare login. Each run costs a few seconds of transcription.
 */
test('one user speaks, the other sees the caption, and the room logs it', async ({ browser }) => {
  test.setTimeout(180_000);
  const pair: Fixture = await signedInPair(browser, origins, target, Date.now().toString(36));
  const { a, b } = pair;
  try {
    // Only A may use the microphone; B's is refused, as on a headset that said no.
    await a.context.grantPermissions(['microphone'], { origin: origins.app });
    const since = Date.now();
    const roomId = await openTestRoom(pair);
    await b.page.goto(`${origins.app}/?room=${roomId}`);
    expect(await welcomedRoom(b.page)).toBe(roomId);
    const errorsOfA: string[] = [];
    // The emulator catches what a frame throws and logs it as an error.
    a.page.on('console', (m) => m.type() === 'error' && errorsOfA.push(m.text()));
    a.page.on('pageerror', (error) => errorsOfA.push(String(error)));
    await enterXR(a.page);
    await enterXR(b.page);
    // A's hand panel shows A's own caption as a sprite, and the right controller's ray
    // crosses the panel.
    await showLeftPalm(a.page);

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

    await test.step('A’s scene keeps running with its caption under the pointer', async () => {
      // An exception in a frame stops three's render loop for good, so none may be thrown.
      await a.page.waitForTimeout(1000);
      expect(errorsOfA).toEqual([]);
    });

    await test.step('the room’s log has A’s utterance', async () => {
      await expect
        .poll(() =>
          roomUtterances(target, roomId, since)
            .map((u) => u.text)
            .join('\n'),
        )
        .toContain('字幕');
      const [first] = roomUtterances(target, roomId, since);
      expect(first?.started_at).toBeLessThanOrEqual(first?.ended_at ?? 0);
    });
  } finally {
    await closePair(pair);
  }
});
