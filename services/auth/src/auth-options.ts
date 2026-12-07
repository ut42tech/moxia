import { oauthProvider } from '@better-auth/oauth-provider';
import { passkey } from '@better-auth/passkey';
import type { BetterAuthOptions } from 'better-auth';
import { admin, bearer, deviceAuthorization, jwt } from 'better-auth/plugins';
import type { PasskeyRegistration } from './invite-registration';
// With their extension: Node, which runs scripts/generate-migration.ts, does not add one.
import { authorizeWithoutRefresh, authorizingSessionHook } from './authorizing-session.ts';
import { ac, roles } from './permissions.ts';

// Imports packages, types, permissions.ts and authorizing-session.ts only:
// scripts/generate-migration.ts loads this file in Node.

/** The only client allowed to ask for a device code (spec 0003). */
export const DEVICE_CLIENT_ID = 'mr-web';

/** The console's OAuth client, a row created in code (not through the client endpoints). */
export const CONSOLE_CLIENT_ID = 'console';

const DAY = 24 * 60 * 60;

/** Per-mode values, from cloudflare.config.ts in the Worker (ADR 0012, 0018). */
export interface AuthSettings {
  /** Origin of the pages that call Better Auth; also the device verification host. */
  baseURL: string;
  /** Passkey relying party ID. Changing it in production makes every passkey unusable. */
  rpID: string;
  trustedOrigins: string[];
  secret: string;
  /** Rate limits on; off only in development (ADR 0012). */
  rateLimit: boolean;
  /** The operator console's origin. Not a trusted origin: it only uses the OAuth endpoints. */
  consoleOrigin: string;
  /** The operator API's resource identifier: the `aud` of the console's access tokens. */
  operatorResource: string;
}

/**
 * Better Auth's configuration: passkeys and device sign-in, no passwords (ADR 0012), and an
 * OAuth server whose only client is the operator console, with operators as an admin role.
 * `registration` is `inviteRegistration(…)`: a first passkey only with an open invite.
 */
export function authOptions(
  settings: AuthSettings,
  database: BetterAuthOptions['database'],
  registration: PasskeyRegistration,
): BetterAuthOptions {
  const { baseURL, rpID, trustedOrigins, secret, rateLimit, operatorResource } = settings;
  // Env types the secret as a string, but it is undefined when it was never set.
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new Error('BETTER_AUTH_SECRET is missing or shorter than 32 characters');
  }
  return {
    appName: 'Moxia',
    baseURL,
    basePath: '/api/auth',
    secret,
    database,
    trustedOrigins,
    // The jwt plugin's /token hands a session a JWT; access tokens come only from
    // /oauth2/token. Admin endpoints are closed in index.ts, as some have path parameters.
    disabledPaths: ['/token'],
    emailAndPassword: { enabled: false },
    session: { expiresIn: 30 * DAY, updateAge: DAY },
    // A sign-in to a web app (the console) keeps its session only until the code's exchange,
    // and authorizing does not extend it.
    hooks: { before: authorizeWithoutRefresh, after: authorizingSessionHook },
    // Counted in D1, so every isolate sees the same counts, per client IP from Cloudflare.
    rateLimit: {
      enabled: rateLimit,
      storage: 'database',
      // The device plugin allows 5 per IP in 30 minutes, which one lab network reaches after
      // about two approvals. 10 a minute still leaves user codes far out of guessing range.
      customRules: { '/device': { window: 60, max: 10 } },
    },
    advanced: { ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] } },
    telemetry: { enabled: false },
    plugins: [
      passkey({
        rpID,
        rpName: 'Moxia',
        origin: new URL(baseURL).origin,
        registration,
        // Sign-in never asks for the address, so the passkey must be discoverable.
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      }),
      deviceAuthorization({
        verificationUri: new URL('/device', baseURL).href,
        validateClient: (clientId) => clientId === DEVICE_CLIENT_ID,
      }),
      bearer(),
      // Signs the OAuth server's access tokens; its keys are served at /jwks. Sessions get no
      // JWT of their own (no set-auth-jwt header, /token disabled above).
      jwt({ disableSettingJwtHeader: true }),
      oauthProvider({
        // account-web's page; it signs in with a passkey and continues the authorization.
        loginPage: '/sign-in',
        // Required by the plugin; the console's client skips consent.
        consentPage: '/sign-in',
        // No offline_access, so no refresh tokens.
        scopes: ['openid', 'profile', 'email'],
        resources: [{ identifier: operatorResource, accessTokenTtl: 60 * 60 }],
        // Better Auth is built per request here, so seed the resource once per isolate, and
        // let a changed lifetime reach the stored row.
        resourceSeedScope: 'process',
        resourceSeedMode: 'merge',
        cachedTrustedClients: new Set([CONSOLE_CLIENT_ID]),
        // Clients and resources are created in code only: no session may manage them.
        clientPrivileges: () => false,
        resourcePrivileges: () => false,
      }),
      // Operators are a role. Impersonation: no role has the permission, and every
      // /admin/* endpoint is closed in index.ts.
      admin({ ac, roles, defaultRole: 'user' }),
    ],
  };
}
