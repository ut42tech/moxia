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
      name: 'moxia-auth',
      compatibilityDate: '2026-11-27',
      compatibilityFlags: ['nodejs_compat'],
      entrypoint,
      domains: ['moxia-auth.ut42tech.com'],
      env: {
        ENVIRONMENT: bindings.text(dev ? 'development' : 'production'),
        ALLOWED_ORIGINS: bindings.text(dev ? devAppOrigins() : 'https://moxia.ut42tech.com'),
        DB: bindings.d1({ name: 'moxia-auth' }),
        // The pages that use Better Auth: account-web, on the auth host in production (ADR 0018).
        BETTER_AUTH_URL: bindings.text(
          dev ? 'https://localhost:8789' : 'https://moxia-auth.ut42tech.com',
        ),
        // Permanent in production: changing it makes every registered passkey unusable.
        PASSKEY_RP_ID: bindings.text(dev ? 'localhost' : 'moxia-auth.ut42tech.com'),
        BETTER_AUTH_SECRET: bindings.secret(),
      },
    },
  };
});
