import { getLocalJwksSource } from '@better-auth/oauth-provider/internal';
import { isAPIError } from 'better-auth/api';
import { requestToResourceInput, verifyAccessTokenRequest } from 'better-auth/oauth2';
import type { MiddlewareHandler } from 'hono';
import { createAuth } from './auth';
import type { Permission } from './permissions';

/**
 * Who is calling the operator API: a user, with the console's access token for the operator
 * resource, or the machine (`pnpm invite`), with the operator token.
 */
export type Principal = { kind: 'machine' } | { kind: 'user'; userId: string };

export type OperatorEnv = { Bindings: Env; Variables: { principal: Principal } };

async function sha256(text: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
}

/**
 * Whether `given` is the operator token: null when the Worker has no usable token, so it is
 * refused whatever the request sends. Env types the secret as a string, but it is undefined
 * when it was never set.
 */
export async function isOperatorToken(env: Env, given: string): Promise<boolean | null> {
  const expected: unknown = env.OPERATOR_TOKEN;
  if (typeof expected !== 'string' || expected.length < 32) return null;
  // Comparing digests keeps the lengths equal, which timingSafeEqual requires.
  return crypto.subtle.timingSafeEqual(await sha256(given), await sha256(expected));
}

/** A JWS in compact form has three parts; neither the operator token nor a session token does. */
const isJwt = (value: string) => value.split('.').length === 3;

/**
 * Sets `principal`, or answers 401 (503 for a non-JWT when the Worker has no operator token,
 * as the invite route did). A JWT is only ever checked as an access token (issuer this
 * server, audience the operator resource, keys read in-process); anything else after `Bearer`
 * only against the operator token. A session token is neither, so it is refused.
 */
export function operatorAuth(): MiddlewareHandler<OperatorEnv> {
  return async (c, next) => {
    const authorization = c.req.header('authorization') ?? '';
    const bearer = /^Bearer (.+)$/u.exec(authorization)?.[1];

    if (bearer !== undefined && !isJwt(bearer)) {
      const machine = await isOperatorToken(c.env, bearer);
      if (machine === null) return c.json({ error: 'operator_disabled' }, 503);
      if (!machine) return c.json({ error: 'unauthorized' }, 401);
      c.set('principal', { kind: 'machine' });
      return next();
    }

    const ctx = await createAuth(c.env).$context;
    let sub: unknown;
    try {
      ({ sub } = await verifyAccessTokenRequest(requestToResourceInput(c.req.raw), {
        // The issuer the OAuth server signs with: the jwt plugin sets none, so Better Auth's
        // base URL with its base path (https://auth.moxia.dev/api/auth).
        verifyOptions: { issuer: ctx.baseURL, audience: c.env.OPERATOR_RESOURCE },
        ...getLocalJwksSource(ctx, c.req.raw),
      }));
    } catch (error) {
      // A refused token; anything else (the key set unreadable) is a server error.
      if (isAPIError(error)) return c.json({ error: 'unauthorized' }, 401);
      throw error;
    }
    if (typeof sub !== 'string' || sub.length === 0) {
      return c.json({ error: 'unauthorized' }, 401);
    }
    c.set('principal', { kind: 'user', userId: sub });
    return next();
  };
}

/**
 * The admin plugin's server call. `authOptions` returns the general `BetterAuthOptions`, so
 * `auth.api`'s type does not list plugin endpoints.
 */
interface AdminApi {
  userHasPermission(input: {
    body: { userId: string; permissions: Permission };
  }): Promise<{ success: boolean }>;
}

/**
 * After `operatorAuth`: the machine may do anything; a user needs the permission in their
 * role now. A valid token only says who the user is, since any signed-in user can get one.
 */
export function requirePermission(permission: Permission): MiddlewareHandler<OperatorEnv> {
  return async (c, next) => {
    const principal = c.get('principal');
    if (principal.kind === 'machine') return next();
    let allowed = false;
    try {
      // Body only: with headers the endpoint would check the request's session instead.
      const api = createAuth(c.env).api as unknown as AdminApi;
      const result = await api.userHasPermission({
        body: { userId: principal.userId, permissions: permission },
      });
      allowed = result.success === true;
    } catch (error) {
      // The user is gone.
      if (!isAPIError(error)) throw error;
    }
    if (!allowed) return c.json({ error: 'forbidden' }, 403);
    return next();
  };
}
