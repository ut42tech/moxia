import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite-plus';
import mkcert from 'vite-plugin-mkcert';

export default defineConfig({
  plugins: [
    cloudflare({
      inspectorPort: 9230,
      // room and agent run in this dev process: across separate dev processes (the dev
      // registry) an Agent loses its Durable Object name. They are still separate Workers,
      // built and deployed from their own directories (ADR 0016).
      auxiliaryWorkers: [
        { configPath: '../room/wrangler.jsonc', devOnly: true },
        { configPath: '../agent/wrangler.jsonc', devOnly: true },
      ],
    }),
    mkcert(),
  ],
  // cors: false — the Worker's own CORS (ALLOWED_ORIGINS) is the only one, as in production.
  server: { host: true, port: 8787, strictPort: true, cors: false },
});
