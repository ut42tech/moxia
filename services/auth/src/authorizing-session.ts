import { createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';

// Imports packages only: auth-options.ts loads this file, and scripts/generate-migration.ts
// loads that one in Node.

/**
 * How long a session made to authorize an app lasts: the authorization code's lifetime (the
 * OAuth server's default `codeExpiresIn`). The token exchange looks the session up, so it
 * cannot end before that; if the app never exchanges the code, it ends on its own here.
 */
export const AUTHORIZING_SESSION_SECONDS = 600;

/** The parts of Better Auth's hook context this uses. */
export interface HookContext {
  path: string;
  body?: unknown;
  context: {
    returned?: unknown;
    newSession?: { session: { id: string } } | null;
    adapter: {
      update(args: {
        model: string;
        where: { field: string; value: string }[];
        update: Record<string, unknown>;
      }): Promise<unknown>;
      delete(args: { model: string; where: { field: string; value: string }[] }): Promise<void>;
    };
    logger: { error(message: string, ...args: unknown[]): void };
  };
}

const field = (body: unknown, name: string): unknown =>
  typeof body === 'object' && body !== null ? (body as Record<string, unknown>)[name] : undefined;

/** The `sid` claim of a JWT in a token response, or null. */
function sidOf(token: unknown): string | null {
  if (typeof token !== 'string') return null;
  try {
    const [, payload] = token.split('.');
    const json = atob((payload ?? '').replace(/-/g, '+').replace(/_/g, '/'));
    const sid: unknown = (JSON.parse(json) as { sid?: unknown }).sid;
    return typeof sid === 'string' && sid.length > 0 ? sid : null;
  } catch {
    return null;
  }
}

/**
 * The session (`sid`) a successful token response was issued for: from the access token, or
 * from the id token when the access token is opaque (no `resource`).
 */
export function sessionIdOf(returned: unknown): string | null {
  return sidOf(field(returned, 'access_token')) ?? sidOf(field(returned, 'id_token'));
}

/**
 * Keeps the session that a web app's sign-in (account-web's `/sign-in`) creates no longer than
 * it is needed. A passkey sign-in that continues an authorization (it carries `oauth_query`)
 * gets a session that ends with the code; the code's exchange then ends it at once. The
 * browser's cookie is left pointing at nothing, so no other page finds the browser signed in.
 */
export async function limitAuthorizingSession(ctx: HookContext, now = new Date()): Promise<void> {
  const { adapter, logger } = ctx.context;
  if (ctx.path === '/oauth2/token') {
    if (field(ctx.body, 'grant_type') !== 'authorization_code') return;
    const sid = sessionIdOf(ctx.context.returned);
    if (!sid) return;
    try {
      await adapter.delete({ model: 'session', where: [{ field: 'id', value: sid }] });
    } catch (error) {
      // The tokens are issued and the code is used: answer anyway; the session ends by itself.
      logger.error('could not end the authorizing session', error);
    }
    return;
  }
  const session = ctx.context.newSession?.session;
  if (!session || !field(ctx.body, 'oauth_query')) return;
  await adapter.update({
    model: 'session',
    where: [{ field: 'id', value: session.id }],
    update: { expiresAt: new Date(now.getTime() + AUTHORIZING_SESSION_SECONDS * 1000) },
  });
}

/**
 * Better Auth's `hooks.before`. `/oauth2/authorize` reads the browser's session with a refresh,
 * which would stretch a session limited above to the full 30 days (its `updateAge` test always
 * passes for so short a session). Reading it here first, without a refresh, leaves the endpoint
 * that copy (`getSessionFromCtx` returns `context.session` when it is set).
 */
export const authorizeWithoutRefresh = createAuthMiddleware(async (ctx) => {
  if (ctx.path !== '/oauth2/authorize' || ctx.context.session) return;
  ctx.context.session = await getSessionFromCtx(ctx, { disableRefresh: true });
});

/** Better Auth's `hooks.after`, running {@link limitAuthorizingSession} on every endpoint. */
export const authorizingSessionHook = createAuthMiddleware(async (ctx) => {
  await limitAuthorizingSession(ctx as unknown as HookContext);
});
