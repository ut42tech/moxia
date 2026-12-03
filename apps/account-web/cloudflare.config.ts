import { defineConfig, triggers } from 'cf/config';
import { CLOUDFLARE_ACCOUNT } from '../../cloudflare-account.ts';

// Static files only, like mr-web: no Worker code. `vp build` writes them to dist/, and
// `cf deploy ./dist` uploads them. The app shares auth's host (ADR 0018): this route takes
// every path, and auth's more specific `/api/*` route wins for its endpoints.
export default defineConfig({
  accountId: CLOUDFLARE_ACCOUNT,
  worker: {
    name: 'moxia-account-web',
    compatibilityDate: '2026-11-27',
    // Unknown paths get index.html, so the client router handles /invite/… and /device.
    assets: { notFoundHandling: 'single-page-application' },
    triggers: [triggers.fetch({ pattern: 'auth.moxia.dev/*', zone: 'moxia.dev' })],
  },
});
