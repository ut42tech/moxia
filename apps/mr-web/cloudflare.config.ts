import { defineConfig } from 'cf/config';
import { CLOUDFLARE_ACCOUNT } from '../../cloudflare-account.ts';

// Static files only (ADR 0016): no Worker code. `vp build` writes them to dist/, and
// `cf deploy ./dist` uploads them. The services have their own hosts.
export default defineConfig({
  accountId: CLOUDFLARE_ACCOUNT,
  worker: {
    name: 'moxia-mr-web',
    compatibilityDate: '2026-11-27',
    domains: ['app.moxia.dev'],
  },
});
