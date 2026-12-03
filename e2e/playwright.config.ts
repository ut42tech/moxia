import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { originsFor, targetName } from './src/target';

const target = targetName(process.env);

/**
 * End-to-end tests (ADR 0025). One worker and no retries: production's test accounts and
 * rooms are shared between tests, and flakiness should show, not be retried away.
 */
export default defineConfig({
  testDir: './tests',
  globalSetup: './src/global-setup.ts',
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: originsFor(target).app,
    // The dev servers use a local certificate (vite-plugin-mkcert).
    ignoreHTTPSErrors: target === 'local',
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
    // A stuck click fails as an error, so cleanup (and the sign-count write-back) still runs.
    actionTimeout: 15_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // Spec 0005: microphones play a synthesized sentence (only contexts granted the
    // permission can use it), and audio starts without a click, as the emulator enters
    // mixed reality without one.
    launchOptions:
      target === 'local'
        ? {
            // Full Chromium in new headless mode: the default headless shell has no
            // microphone (getUserMedia is NotSupportedError).
            channel: 'chromium',
            args: [
              '--use-fake-device-for-media-stream',
              `--use-file-for-fake-audio-capture=${join(import.meta.dirname, 'fixtures/speech-ja.wav')}`,
              '--autoplay-policy=no-user-gesture-required',
            ],
          }
        : {},
  },
});
