import type { BrowserContext } from '@playwright/test';
import type { Origins } from './target';

/**
 * Counts requests to `/api/auth/device`, the endpoint auth limits to 10 per minute per IP
 * (`customRules['/device']` in `services/auth/src/auth-options.ts`; polling `/device/token`
 * is not in that rule). Returns a reader for the count so far.
 */
export function countDeviceRequests(context: BrowserContext, origins: Origins): () => number {
  // Locally account-web proxies `/api` to auth from its own origin.
  const hosts = new Set([new URL(origins.auth).origin, new URL(origins.account).origin]);
  let count = 0;
  context.on('request', (request) => {
    const url = new URL(request.url());
    if (hosts.has(url.origin) && url.pathname === '/api/auth/device') count += 1;
  });
  return () => count;
}
