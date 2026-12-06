import { join } from 'node:path';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vite-plus';
import { boundWorkers } from './test/workers';

// Tests run in the `test` mode, which gets the production vars from cloudflare.config.ts.
export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      config: true,
      miniflare: {
        workers: boundWorkers(),
        bindings: {
          TICKET_SECRET: 'test-ticket-secret-not-used-anywhere-else',
          // room's migrations: api is tested against the schema room owns (ADR 0024).
          TEST_MIGRATIONS: await readD1Migrations(join(import.meta.dirname, '../room/migrations')),
          // agent's migrations: galleries are read from the schema agent owns (spec 0011).
          TEST_AGENT_MIGRATIONS: await readD1Migrations(
            join(import.meta.dirname, '../agent/migrations'),
          ),
        },
      },
    }),
  ],
  test: { setupFiles: ['./test/apply-migrations.ts'] },
}));
