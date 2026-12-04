import { join } from 'node:path';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vite-plus';

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      config: true,
      // No remote bindings in tests or CI. No model is called: tests replace the agent's
      // model with the AI SDK's mock.
      remoteBindings: false,
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: await readD1Migrations(join(import.meta.dirname, 'migrations')),
        },
      },
    }),
  ],
  test: {
    setupFiles: ['./test/apply-migrations.ts'],
    // The first call into an Agent loads the Agents SDK through Vitest's module runner. On a
    // cold CI runner that takes 3.5-4.5 s (under 0.5 s locally), close to the 5 s default.
    testTimeout: 30_000,
  },
}));
