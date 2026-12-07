import { betterAuth } from 'better-auth';
import { authOptions, type AuthSettings } from './auth-options';
import { inviteRegistration } from './invite-registration';
import { InviteStore } from './invites';
import { allowedOrigins } from './origins';

/** This mode's Better Auth settings, from the vars in cloudflare.config.ts. */
export function authSettings(env: Env): AuthSettings {
  return {
    baseURL: env.BETTER_AUTH_URL,
    rpID: env.PASSKEY_RP_ID,
    trustedOrigins: allowedOrigins(env),
    secret: env.BETTER_AUTH_SECRET,
    rateLimit: env.ENVIRONMENT !== 'development',
    consoleOrigin: env.CONSOLE_ORIGIN,
    operatorResource: env.OPERATOR_RESOURCE,
  };
}

/** Built per request: D1 is only reachable through `env`. */
export function createAuth(env: Env) {
  return betterAuth(
    authOptions(authSettings(env), env.DB, inviteRegistration(new InviteStore(env.DB))),
  );
}
