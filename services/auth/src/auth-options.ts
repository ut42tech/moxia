import { passkey } from '@better-auth/passkey';
import type { BetterAuthOptions } from 'better-auth';
import { bearer, deviceAuthorization } from 'better-auth/plugins';
import type { PasskeyRegistration } from './invite-registration';

// Imports packages and types only: scripts/generate-migration.ts loads this file in Node.

/** The only client allowed to ask for a device code (spec 0003). */
export const DEVICE_CLIENT_ID = 'mr-web';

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
}

/**
 * Better Auth's configuration: passkeys and device sign-in, no passwords (ADR 0012).
 * `registration` is `inviteRegistration(…)`: a first passkey only with an open invite.
 */
export function authOptions(
  settings: AuthSettings,
  database: BetterAuthOptions['database'],
  registration: PasskeyRegistration,
): BetterAuthOptions {
  const { baseURL, rpID, trustedOrigins, secret, rateLimit } = settings;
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
    emailAndPassword: { enabled: false },
    session: { expiresIn: 30 * DAY, updateAge: DAY },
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
    ],
  };
}
