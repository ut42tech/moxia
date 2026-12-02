import { networkInterfaces } from 'node:os';
import { bindings, defineConfig } from 'cf/config';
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
    worker: {
      name: 'moxia-api',
      compatibilityDate: '2026-11-27',
      compatibilityFlags: ['nodejs_compat'],
      entrypoint,
      domains: ['moxia-api.ut42tech.com'],
      env: {
        ENVIRONMENT: bindings.text(dev ? 'development' : 'production'),
        ALLOWED_ORIGINS: bindings.text(dev ? devAppOrigins() : 'https://moxia.ut42tech.com'),
        // auth's AuthService entrypoint: checks a session, returns id and name only (ADR 0012).
        AUTH: bindings.worker({ worker: 'moxia-auth', exportName: 'AuthService' }),
        // Signs room tickets; 32+ characters.
        TICKET_SECRET: bindings.secret(),
        ROOM: bindings.durableObject({ worker: 'moxia-room', exportName: 'Room' }),
        AGENT: bindings.durableObject({ worker: 'moxia-agent', exportName: 'UserAgent' }),
      },
    },
  };
});
