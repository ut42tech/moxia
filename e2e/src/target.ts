/** Where the end-to-end tests run (ADR 0025): the local dev servers or production. */
export type TargetName = 'local' | 'production';

/**
 * account-web's origin is `account`: its own dev server locally, the auth host in production.
 * `console` is the operator console, which serves auth's operator API on its own host.
 */
export type Origins = { app: string; api: string; auth: string; account: string; console: string };

const ORIGINS: Record<TargetName, Origins> = {
  local: {
    app: 'https://localhost:8081',
    api: 'https://localhost:8787',
    auth: 'https://localhost:8788',
    account: 'https://localhost:8789',
    console: 'https://localhost:8790',
  },
  production: {
    app: 'https://app.moxia.dev',
    api: 'https://api.moxia.dev',
    auth: 'https://auth.moxia.dev',
    account: 'https://auth.moxia.dev',
    console: 'https://console.moxia.dev',
  },
};

export function targetName(env: Record<string, string | undefined>): TargetName {
  const value = env.E2E_TARGET ?? 'local';
  if (value === 'local' || value === 'production') return value;
  throw new Error(`unknown E2E_TARGET: ${value}`);
}

export function originsFor(name: TargetName): Origins {
  return ORIGINS[name];
}

/** Fails fast, before any browser starts, when api or auth does not answer its health check. */
export async function checkServices(
  name: TargetName,
  fetchFn: (url: string) => Promise<Response> = fetch,
): Promise<void> {
  const { api, auth } = originsFor(name);
  for (const [origin, url] of [
    [api, `${api}/health`],
    [auth, `${auth}/api/health`],
  ] as const) {
    const res = await fetchFn(url).catch(() => null);
    if (!res?.ok) {
      const hint = name === 'local' ? ' — start them with pnpm dev' : '';
      throw new Error(`services are not reachable at ${origin}${hint}`);
    }
  }
}
