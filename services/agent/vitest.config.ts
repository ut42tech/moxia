import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  plugins: [cloudflareTest({ config: true })],
  // The first call into an Agent loads the Agents SDK through Vitest's module runner. On a
  // cold CI runner that takes 3.5-4.5 s (under 0.5 s locally), close to the 5 s default.
  test: { testTimeout: 30_000 },
});
