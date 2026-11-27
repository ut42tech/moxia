import { bindings, defineConfig, exports } from 'cf/config';
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' };

// In development this Worker runs inside api's dev server (see services/api/vite.config.ts).
export default defineConfig({
  worker: {
    name: 'moxia-room',
    compatibilityDate: '2026-11-27',
    compatibilityFlags: ['nodejs_compat'],
    entrypoint,
    // Reached only through bindings; no public host.
    workersDev: false,
    env: {
      ROOM: bindings.durableObject({ worker: 'moxia-room', exportName: 'Room' }),
      AGENT: bindings.durableObject({ worker: 'moxia-agent', exportName: 'UserAgent' }),
    },
    exports: {
      Room: exports.durableObject({ storage: 'sqlite' }),
    },
  },
});
