import type { MiddlewareHandler } from 'hono';
import { cors } from 'hono/cors';

/**
 * The only paths the operator console may call from the browser: the token and revocation
 * endpoints and the metadata documents. The console is a public client with no cookies, so
 * nothing else needs CORS, and its origin is deliberately not in ALLOWED_ORIGINS.
 */
export const oauthCorsPaths: readonly string[] = [
  '/api/auth/oauth2/token',
  '/api/auth/oauth2/revoke',
  '/.well-known/oauth-authorization-server/api/auth',
  '/api/auth/.well-known/oauth-authorization-server',
  '/api/auth/.well-known/openid-configuration',
];

/** Allows `env.CONSOLE_ORIGIN` and no other origin, without credentials. */
export function oauthCors(env: { CONSOLE_ORIGIN: string }): MiddlewareHandler {
  return cors({
    origin: (origin) => (origin === env.CONSOLE_ORIGIN ? origin : null),
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['content-type', 'authorization'],
    maxAge: 600,
  });
}
