import { networkInterfaces } from 'node:os';
import { bindings, defineConfig } from 'cf/config';
import { CLOUDFLARE_ACCOUNT } from '../../cloudflare-account.ts';
import { AGENT_DATABASE } from '../agent/database.ts';
import { IMAGES_BUCKET } from '../agent/images-bucket.ts';
import { ROOM_DATABASE } from '../room/database.ts';
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' };

/** mr-web's dev origins: localhost and this machine's LAN addresses, which headsets use. */
function devAppOrigins(): string {
  const lan = Object.values(networkInterfaces())
    .flat()
    .flatMap((a) => (a && a.family === 'IPv4' && !a.internal ? [a.address] : []));
  return ['localhost', ...lan].map((host) => `https://${host}:8081`).join(',');
}

// Vars are set per mode here: env files only fill in secrets. Production is the default
// (build, deploy, tests); `vp dev` runs in development mode.
export default defineConfig(({ mode }) => {
  const dev = mode === 'development';
  return {
    accountId: CLOUDFLARE_ACCOUNT,
    worker: {
      name: 'moxia-api',
      compatibilityDate: '2026-11-27',
      compatibilityFlags: ['nodejs_compat'],
      // Workers Logs: keep console output and errors to read after the fact.
      observability: { enabled: true },
      entrypoint,
      domains: ['api.moxia.dev'],
      env: {
        ENVIRONMENT: bindings.text(dev ? 'development' : 'production'),
        ALLOWED_ORIGINS: bindings.text(dev ? devAppOrigins() : 'https://app.moxia.dev'),
        // auth's AuthService entrypoint: checks a session, returns id and name only (ADR 0012).
        AUTH: bindings.worker({ worker: 'moxia-auth', exportName: 'AuthService' }),
        // Signs room tickets; 32+ characters.
        TICKET_SECRET: bindings.secret(),
        ROOM: bindings.durableObject({ worker: 'moxia-room', exportName: 'Room' }),
        // room's database, read for the room list; only the Room DO writes it (ADR 0024).
        ROOM_DB: bindings.d1({
          name: ROOM_DATABASE.name,
          id: dev ? ROOM_DATABASE.localId : ROOM_DATABASE.productionId,
        }),
        AGENT: bindings.durableObject({ worker: 'moxia-agent', exportName: 'UserAgent' }),
        // agent's database, read for galleries (spec 0011); only the UserAgent DO writes it.
        AGENT_DB: bindings.d1({
          name: AGENT_DATABASE.name,
          id: dev ? AGENT_DATABASE.localId : AGENT_DATABASE.productionId,
        }),
        // Picture files, read only (spec 0011, ADR 0028).
        IMAGES: bindings.r2({ name: IMAGES_BUCKET.name }),
      },
    },
  };
});
