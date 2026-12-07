import { env } from 'cloudflare:workers';
import { getMigrations } from 'better-auth/db/migration';
import { describe, expect, test } from 'vite-plus/test';
import { authOptions, DEVICE_CLIENT_ID, type AuthSettings } from './auth-options';
import { inviteRegistration, NO_INVITES } from './invite-registration';

const settings: AuthSettings = {
  baseURL: 'https://auth.moxia.dev',
  rpID: 'auth.moxia.dev',
  trustedOrigins: ['https://app.moxia.dev'],
  secret: 'x'.repeat(32),
  rateLimit: true,
  consoleOrigin: 'https://console.moxia.dev',
  operatorResource: 'https://console.moxia.dev/api/operator',
};
const registration = inviteRegistration(NO_INVITES);

describe('authOptions', () => {
  test('the committed migrations match the configuration', async () => {
    const { toBeCreated, toBeAdded, toBeAddedIndexes } = await getMigrations(
      authOptions(settings, env.DB, registration),
      { throwOnUnsafe: false },
    );
    expect({ toBeCreated, toBeAdded, toBeAddedIndexes }).toEqual({
      toBeCreated: [],
      toBeAdded: [],
      toBeAddedIndexes: [],
    });
  });

  test('passwords are off and the base path is /api/auth', () => {
    const options = authOptions(settings, env.DB, registration);
    expect(options.emailAndPassword?.enabled).toBe(false);
    expect(options.basePath).toBe('/api/auth');
    expect(options.telemetry?.enabled).toBe(false);
    expect(options.session).toMatchObject({ expiresIn: 2_592_000, updateAge: 86_400 });
  });

  test('a short secret is refused', () => {
    expect(() => authOptions({ ...settings, secret: 'short' }, env.DB, registration)).toThrow(
      /BETTER_AUTH_SECRET/,
    );
  });

  test('a missing secret is refused by name', () => {
    // A deploy or dev server without the secret has `undefined` here, whatever Env says.
    const secret = undefined as unknown as string;
    expect(() => authOptions({ ...settings, secret }, env.DB, registration)).toThrow(
      /BETTER_AUTH_SECRET/,
    );
  });

  test('rate limits are counted in D1 per client IP, /device 10 a minute', () => {
    const options = authOptions(settings, env.DB, registration);
    expect(options.rateLimit).toMatchObject({
      enabled: true,
      storage: 'database',
      customRules: { '/device': { window: 60, max: 10 } },
    });
    expect(options.advanced?.ipAddress?.ipAddressHeaders).toEqual(['cf-connecting-ip']);
  });

  test('rate limits are off when the settings say so (development)', () => {
    const options = authOptions({ ...settings, rateLimit: false }, env.DB, registration);
    expect(options.rateLimit?.enabled).toBe(false);
  });

  test('jwt, the OAuth server and admin are installed', () => {
    const ids = authOptions(settings, env.DB, registration).plugins?.map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining(['jwt', 'oauth-provider', 'admin']));
  });

  test('the OAuth server: login at /sign-in, no refresh tokens, the operator API for an hour', () => {
    const plugin = authOptions(settings, env.DB, registration).plugins?.find(
      (p) => p.id === 'oauth-provider',
    ) as unknown as { options: Record<string, unknown> };
    expect(plugin.options).toMatchObject({
      loginPage: '/sign-in',
      consentPage: '/sign-in',
      scopes: ['openid', 'profile', 'email'],
      resources: [{ identifier: 'https://console.moxia.dev/api/operator', accessTokenTtl: 3600 }],
      cachedTrustedClients: new Set(['console']),
    });
  });

  test("the jwt plugin's session /token is closed; only /oauth2/token issues tokens", () => {
    expect(authOptions(settings, env.DB, registration).disabledPaths).toContain('/token');
  });

  test('the console origin is not a trusted origin', () => {
    const options = authOptions(settings, env.DB, registration);
    expect(options.trustedOrigins).not.toContain('https://console.moxia.dev');
  });

  test('the device client id is mr-web', () => {
    expect(DEVICE_CLIENT_ID).toBe('mr-web');
  });
});
