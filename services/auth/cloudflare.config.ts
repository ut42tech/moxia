import { networkInterfaces } from 'node:os';
import { bindings, defineConfig, triggers } from 'cf/config';
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' };

/** mr-web's dev origins: localhost and this machine's LAN addresses, which headsets use. */
function devAppOrigins(): string {
  const lan = Object.values(networkInterfaces())
    .flat()
    .flatMap((a) => (a && a.family === 'IPv4' && !a.internal ? [a.address] : []));
  return ['localhost', ...lan].map((host) => `https://${host}:8081`).join(',');
}

/** The local D1 database's ID in development (`db:migrate:local`); never a real database. */
export const LOCAL_DB_ID = '00000000-0000-4000-8000-00000000a0a0';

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
      // Only /api/* is auth's; the rest of the host is account-web's (ADR 0018).
      triggers: [
        triggers.fetch({ pattern: 'moxia-auth.ut42tech.com/api/*', zone: 'ut42tech.com' }),
        // Removes expired verification, device code and rate-limit rows (03:00 JST).
        triggers.scheduled({ schedule: '0 18 * * *' }),
      ],
      env: {
        ENVIRONMENT: bindings.text(dev ? 'development' : 'production'),
        ALLOWED_ORIGINS: bindings.text(dev ? devAppOrigins() : 'https://moxia.ut42tech.com'),
        // Production gets its database on the first deploy. Locally, `cf d1 migrations apply`
        // needs an ID in UUID form, so development uses a fixed one that exists only on disk.
        DB: bindings.d1(dev ? { name: 'moxia-auth', id: LOCAL_DB_ID } : { name: 'moxia-auth' }),
        // The pages that use Better Auth: account-web, on the auth host in production (ADR 0018).
        BETTER_AUTH_URL: bindings.text(
          dev ? 'https://localhost:8789' : 'https://moxia-auth.ut42tech.com',
        ),
        // Permanent in production: changing it makes every registered passkey unusable.
        PASSKEY_RP_ID: bindings.text(dev ? 'localhost' : 'moxia-auth.ut42tech.com'),
        BETTER_AUTH_SECRET: bindings.secret(),
        // Lets `pnpm invite` create invites (POST /api/operator/invites); 32+ characters.
        OPERATOR_TOKEN: bindings.secret(),
      },
    },
  };
});
