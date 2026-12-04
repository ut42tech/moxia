import { bindings, defineConfig, exports } from 'cf/config';
import { CLOUDFLARE_ACCOUNT } from '../../cloudflare-account.ts';
import { ROOM_DATABASE } from './database.ts';
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' };

// In development this Worker runs inside api's dev server (see services/api/vite.config.ts).
//
// room and agent bind each other's Durable Objects, and a deploy is refused while the other
// script does not exist. On a fresh account: `cf deploy --mode bootstrap` here (no AGENT),
// then deploy agent, then deploy room again normally.
export default defineConfig(({ mode }) => ({
  accountId: CLOUDFLARE_ACCOUNT,
  worker: {
    name: 'moxia-room',
    compatibilityDate: '2026-11-27',
    compatibilityFlags: ['nodejs_compat'],
    // Workers Logs: keep console output and errors to read after the fact.
    observability: { enabled: true },
    entrypoint,
    // Reached only through bindings; no public host.
    workersDev: false,
    env: {
      ROOM: bindings.durableObject({ worker: 'moxia-room', exportName: 'Room' }),
      // The room log (ADR 0024), pinned by ID. Locally a fixed ID that exists only on disk.
      DB: bindings.d1({
        name: ROOM_DATABASE.name,
        id: mode === 'development' ? ROOM_DATABASE.localId : ROOM_DATABASE.productionId,
      }),
      // Speech to text (ADR 0009). Workers AI has no local models, so development uses the
      // real service through the Cloudflare login.
      AI: bindings.ai({ dev: { remote: true } }),
      ...(mode === 'bootstrap'
        ? {}
        : { AGENT: bindings.durableObject({ worker: 'moxia-agent', exportName: 'UserAgent' }) }),
    },
    exports: {
      Room: exports.durableObject({ storage: 'sqlite' }),
    },
  },
}));
