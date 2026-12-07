import { networkInterfaces } from 'node:os';
import { bindings, defineConfig, triggers } from 'cf/config';
import { CLOUDFLARE_ACCOUNT } from '../../cloudflare-account.ts';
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

/** The production D1 database, created by the first deploy (2026-12-02). */
export const PRODUCTION_DB_ID = '87f41518-e93c-4fa9-8bca-09b0f6a162ba';

// Vars are set per mode here: env files only fill in secrets. Production is the default
// (build, deploy, tests); `vp dev` runs in development mode.
export default defineConfig(({ mode }) => {
  const dev = mode === 'development';
  return {
    accountId: CLOUDFLARE_ACCOUNT,
    worker: {
      name: 'moxia-auth',
      compatibilityDate: '2026-11-27',
      compatibilityFlags: ['nodejs_compat'],
      // Workers Logs: keep console output and errors to read after the fact.
      observability: { enabled: true },
      entrypoint,
      // Only /api/* is auth's; the rest of the host is account-web's (ADR 0018).
      triggers: [
        triggers.fetch({ pattern: 'auth.moxia.dev/api/*', zone: 'moxia.dev' }),
        // The console's calls, on its own host so they are same-origin there.
        triggers.fetch({ pattern: 'console.moxia.dev/api/operator/*', zone: 'moxia.dev' }),
        // Removes expired verification, device code and rate-limit rows (03:00 JST).
        triggers.scheduled({ schedule: '0 18 * * *' }),
      ],
      env: {
        ENVIRONMENT: bindings.text(dev ? 'development' : 'production'),
        ALLOWED_ORIGINS: bindings.text(dev ? devAppOrigins() : 'https://app.moxia.dev'),
        // Pinned by ID, so a deploy never resolves the name to another database. Locally,
        // `cf d1 migrations apply` needs an ID in UUID form, so development uses a fixed one
        // that exists only on disk.
        DB: bindings.d1({ name: 'moxia-auth', id: dev ? LOCAL_DB_ID : PRODUCTION_DB_ID }),
        // The pages that use Better Auth: account-web, on the auth host in production (ADR 0018).
        BETTER_AUTH_URL: bindings.text(dev ? 'https://localhost:8789' : 'https://auth.moxia.dev'),
        // Permanent in production: changing it makes every registered passkey unusable.
        PASSKEY_RP_ID: bindings.text(dev ? 'localhost' : 'auth.moxia.dev'),
        // The operator console. Not in ALLOWED_ORIGINS: it calls only the OAuth endpoints
        // cross-origin, and its operator API on its own host.
        CONSOLE_ORIGIN: bindings.text(dev ? 'https://localhost:8790' : 'https://console.moxia.dev'),
        // The operator API's resource identifier, the `aud` of the console's access tokens.
        OPERATOR_RESOURCE: bindings.text(
          dev ? 'https://localhost:8790/api/operator' : 'https://console.moxia.dev/api/operator',
        ),
        BETTER_AUTH_SECRET: bindings.secret(),
        // Lets `pnpm invite` create invites (POST /api/operator/invites); 32+ characters.
        OPERATOR_TOKEN: bindings.secret(),
        // Sends invite emails for the console. Locally it only logs them.
        EMAIL: bindings.sendEmail({ allowedSenderAddresses: ['invite@moxia.dev'] }),
      },
    },
  };
});
