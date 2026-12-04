import { join } from 'node:path';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vite-plus';

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      config: true,
      // No remote bindings in tests or CI. Deepgram is never called: speech tests replace the
      // room's transcriber with a fake.
      remoteBindings: false,
      miniflare: {
        bindings: {
          DEEPGRAM_API_KEY: 'test-deepgram-key-not-used',
          TEST_MIGRATIONS: await readD1Migrations(join(import.meta.dirname, 'migrations')),
        },
      },
    }),
  ],
  test: { setupFiles: ['./test/apply-migrations.ts'] },
}));
