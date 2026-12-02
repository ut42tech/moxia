import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/** `pnpm e2e:prod:setup`: creates production's test accounts and rooms once (ADR 0025). */
export default defineConfig({
  ...base,
  testDir: './setup',
  testMatch: '*.setup.ts',
  globalSetup: undefined,
});
