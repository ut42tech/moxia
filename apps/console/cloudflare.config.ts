import { defineConfig, triggers } from 'cf/config';
import { CLOUDFLARE_ACCOUNT } from '../../cloudflare-account.ts';

// Static files only, like account-web: no Worker code. `vp build` writes them to dist/, and
// `cf deploy ./dist` uploads them. The console has its own host (ADR 0018, 0031): this route
// takes every path, and auth's more specific `/api/operator/*` route wins for its endpoints.
export default defineConfig({
  accountId: CLOUDFLARE_ACCOUNT,
  worker: {
    name: 'moxia-console',
    compatibilityDate: '2026-11-27',
    // Unknown paths get index.html, so the client router handles them.
    assets: { notFoundHandling: 'single-page-application' },
    triggers: [triggers.fetch({ pattern: 'console.moxia.dev/*', zone: 'moxia.dev' })],
  },
});
