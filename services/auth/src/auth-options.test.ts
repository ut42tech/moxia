import { env } from 'cloudflare:workers';
import { getMigrations } from 'better-auth/db/migration';
import { describe, expect, test } from 'vite-plus/test';
import { authOptions, DEVICE_CLIENT_ID, type AuthSettings } from './auth-options';
import { inviteRegistration, NO_INVITES } from './invite-registration';

const settings: AuthSettings = {
  baseURL: 'https://moxia-auth.ut42tech.com',
  rpID: 'moxia-auth.ut42tech.com',
  trustedOrigins: ['https://moxia.ut42tech.com'],
  secret: 'x'.repeat(32),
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

  test('the device client id is mr-web', () => {
    expect(DEVICE_CLIENT_ID).toBe('mr-web');
  });
});
