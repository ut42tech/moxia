import { defineConfig } from 'vite-plus';

// Unit tests only; the IWSDK dev plugin in vite.config.ts is not needed for them.
export default defineConfig({
  test: { include: ['src/**/*.test.ts'] },
});
