import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vite-plus';
import { boundWorkers } from './test/workers';

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc' },
      // Tests use fixed vars, never a developer's local .dev.vars.
      miniflare: {
        bindings: { ENVIRONMENT: 'production', ALLOWED_ORIGINS: 'https://moxia.ut42tech.com' },
        workers: boundWorkers(),
      },
    }),
  ],
  test: { globalSetup: ['./test/workers.ts'] },
});
