import { bindings, defineConfig, exports } from 'cf/config';
import { CLOUDFLARE_ACCOUNT } from '../../cloudflare-account.ts';
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' };

// In development this Worker runs inside api's dev server (see services/api/vite.config.ts).
export default defineConfig({
  accountId: CLOUDFLARE_ACCOUNT,
  worker: {
    name: 'moxia-agent',
    compatibilityDate: '2026-11-27',
    compatibilityFlags: ['nodejs_compat'],
    // Workers Logs: keep console output and errors to read after the fact.
    observability: { enabled: true },
    entrypoint,
    // Reached only through bindings; no public host.
    workersDev: false,
    env: {
      AGENT: bindings.durableObject({ worker: 'moxia-agent', exportName: 'UserAgent' }),
      ROOM: bindings.durableObject({ worker: 'moxia-room', exportName: 'Room' }),
    },
    exports: {
      UserAgent: exports.durableObject({ storage: 'sqlite' }),
    },
  },
});
