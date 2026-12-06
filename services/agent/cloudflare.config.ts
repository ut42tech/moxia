import { bindings, defineConfig, exports } from 'cf/config';
import { CLOUDFLARE_ACCOUNT } from '../../cloudflare-account.ts';
import { AGENT_DATABASE } from './database.ts';
import { IMAGES_BUCKET } from './images-bucket.ts';
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' };

// In development this Worker runs inside api's dev server (see services/api/vite.config.ts).
export default defineConfig(({ mode }) => ({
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
      // The agents' outputs (ADR 0028), pinned by ID. Locally a fixed ID that exists only on disk.
      DB: bindings.d1({
        name: AGENT_DATABASE.name,
        id: mode === 'development' ? AGENT_DATABASE.localId : AGENT_DATABASE.productionId,
      }),
      // Language models through AI Gateway (ADR 0007). Catalog models run only on Cloudflare,
      // so development uses the real service through the Cloudflare login.
      AI: bindings.ai({ dev: { remote: true } }),
      // Picture files, images/<imageId> (spec 0011); only the image Workflow writes them.
      IMAGES: bindings.r2({ name: IMAGES_BUCKET.name }),
      // One instance per drawing (ADR 0013), started by the UserAgent.
      IMAGE_WORKFLOW: bindings.workflow({
        name: 'moxia-image',
        worker: 'moxia-agent',
        exportName: 'ImageWorkflow',
      }),
    },
    exports: {
      UserAgent: exports.durableObject({ storage: 'sqlite' }),
      ImageWorkflow: exports.workflow({ name: 'moxia-image' }),
    },
  },
}));
