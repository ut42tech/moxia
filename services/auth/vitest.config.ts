import { join } from 'node:path';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vite-plus';

// Tests run in the `test` mode, which gets the production vars from cloudflare.config.ts.
export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      config: true,
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: await readD1Migrations(join(import.meta.dirname, 'migrations')),
          BETTER_AUTH_SECRET: 'test-secret-not-used-anywhere-else-000',
          OPERATOR_TOKEN: 'test-operator-token-not-used-anywhere-else-000',
        },
      },
    }),
  ],
  test: { setupFiles: ['./test/apply-migrations.ts'] },
}));
