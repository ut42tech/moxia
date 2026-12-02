import type { D1Migration } from 'cloudflare:test';

declare global {
  namespace Cloudflare {
    interface Env {
      /** room's `migrations/`, read by vitest.config.ts; tests only. */
      TEST_MIGRATIONS: D1Migration[];
    }
  }
}
