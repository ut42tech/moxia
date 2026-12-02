import { defineConfig } from 'vite-plus';

// Only the helpers' unit tests; the Playwright specs in tests/ run with `pnpm e2e`.
export default defineConfig({
  test: { include: ['src/**/*.test.ts'] },
});
