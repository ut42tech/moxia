import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vite-plus';
import { boundWorkers } from './test/workers';

// Tests run in the `test` mode, which gets the production vars from cloudflare.config.ts.
export default defineConfig({
  plugins: [
    cloudflareTest({
      config: true,
      miniflare: {
        workers: boundWorkers(),
        bindings: { TICKET_SECRET: 'test-ticket-secret-not-used-anywhere-else' },
      },
    }),
  ],
});
