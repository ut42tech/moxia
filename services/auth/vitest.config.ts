import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc' },
      // Tests use the production vars, never a developer's local .dev.vars.
      miniflare: {
        bindings: { ENVIRONMENT: 'production', ALLOWED_ORIGINS: 'https://moxia.ut42tech.com' },
      },
    }),
  ],
});
