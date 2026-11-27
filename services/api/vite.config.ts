import { resolve } from 'node:path';
import { loadAndParseConfig } from '@cloudflare/config';
import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite-plus';
import mkcert from 'vite-plugin-mkcert';

/**
 * A bound Worker's parsed config, read from its own cloudflare.config.ts. Loaded at run time,
 * not imported: Vite's config bundler cannot follow its `cf-worker` entrypoint import.
 */
async function sibling(service: string, mode: string) {
  const path = resolve(import.meta.dirname, '..', service, 'cloudflare.config.ts');
  const { result } = await loadAndParseConfig(path, { mode, isPreview: false });
  if (!result.success || !result.data.worker) throw new Error(`Invalid ${path}`);
  return result.data.worker;
}

export default defineConfig(async ({ mode }) => ({
  plugins: [
    cloudflare({
      inspectorPort: 9230,
      // room and agent run in this dev process: across separate dev processes (the dev
      // registry) an Agent loses its Durable Object name. They are still separate Workers,
      // built and deployed from their own directories (ADR 0016).
      auxiliaryWorkers: [
        { config: await sibling('room', mode), devOnly: true },
        { config: await sibling('agent', mode), devOnly: true },
      ],
    }),
    mkcert(),
  ],
  // cors: false — the Worker's own CORS (ALLOWED_ORIGINS) is the only one, as in production.
  server: { host: true, port: 8787, strictPort: true, cors: false },
}));
