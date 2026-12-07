import { describe, expect, test } from 'vite-plus/test';
import { checkServices, originsFor, targetName } from './target';

describe('targetName', () => {
  test('is local by default', () => {
    expect(targetName({})).toBe('local');
  });

  test('reads E2E_TARGET', () => {
    expect(targetName({ E2E_TARGET: 'production' })).toBe('production');
  });

  test('refuses an unknown target', () => {
    expect(() => targetName({ E2E_TARGET: 'prod' })).toThrow('unknown E2E_TARGET: prod');
  });
});

describe('originsFor', () => {
  test('production serves account-web on the auth host', () => {
    expect(originsFor('production')).toEqual({
      app: 'https://app.moxia.dev',
      api: 'https://api.moxia.dev',
      auth: 'https://auth.moxia.dev',
      account: 'https://auth.moxia.dev',
      console: 'https://console.moxia.dev',
    });
  });

  test('local uses the dev servers', () => {
    expect(originsFor('local')).toEqual({
      app: 'https://localhost:8081',
      api: 'https://localhost:8787',
      auth: 'https://localhost:8788',
      account: 'https://localhost:8789',
      console: 'https://localhost:8790',
    });
  });
});

describe('checkServices', () => {
  const unreachable = () => Promise.reject(new TypeError('fetch failed'));

  test('tells to start the dev servers when local ones are down', async () => {
    await expect(checkServices('local', unreachable)).rejects.toThrow(
      'services are not reachable at https://localhost:8787 — start them with pnpm dev',
    );
  });

  test('names the production origin without the dev hint', async () => {
    const error = await checkServices('production', unreachable).catch((e: Error) => e);
    expect(String(error)).toContain('services are not reachable at https://api.moxia.dev');
    expect(String(error)).not.toContain('pnpm dev');
  });

  test('refuses a non-2xx health answer', async () => {
    const down = () => Promise.resolve(new Response('', { status: 503 }));
    await expect(checkServices('local', down)).rejects.toThrow('not reachable');
  });

  test('passes when api and auth answer', async () => {
    const ok = () => Promise.resolve(new Response('{}', { status: 200 }));
    await expect(checkServices('local', ok)).resolves.toBeUndefined();
  });
});
