import { defineConfig } from 'cf/config';

// Static files only (ADR 0016): no Worker code. `vp build` writes them to dist/, and
// `cf deploy ./dist` uploads them. The services have their own hosts.
export default defineConfig({
  worker: {
    name: 'moxia-mr-web',
    compatibilityDate: '2026-11-27',
    domains: ['moxia.ut42tech.com'],
  },
});
