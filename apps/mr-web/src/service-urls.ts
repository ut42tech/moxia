/** Where mr-web finds the services (ADR 0016): each one has its own host. */
export type ServiceUrls = { api: string; auth: string };

type UrlEnv = { PROD: boolean; VITE_API_URL?: string; VITE_AUTH_URL?: string };

const PRODUCTION: ServiceUrls = {
  api: 'https://moxia-api.ut42tech.com',
  auth: 'https://moxia-auth.ut42tech.com',
};

/** Dev servers' ports (services/api, services/auth). */
const DEV_PORTS = { api: 8787, auth: 8788 } as const;

/**
 * In development the services run on the same machine as mr-web, so their host is the
 * page's host: localhost on the desktop, the LAN IP on a headset.
 */
export function serviceUrls(location: { hostname: string }, env: UrlEnv): ServiceUrls {
  const base = env.PROD
    ? PRODUCTION
    : {
        api: `https://${location.hostname}:${DEV_PORTS.api}`,
        auth: `https://${location.hostname}:${DEV_PORTS.auth}`,
      };
  return { api: env.VITE_API_URL ?? base.api, auth: env.VITE_AUTH_URL ?? base.auth };
}
