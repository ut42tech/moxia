import type { SessionUser } from '@moxia/protocol/rpc';
import { createMiddleware } from 'hono/factory';
import { authStub } from './stubs';

export type SignedIn = { Bindings: Env; Variables: { user: SessionUser } };

const BEARER = /^Bearer (\S+)$/;

/**
 * Lets only a signed-in user through (ADR 0012): the bearer token is checked with auth's
 * AuthService. No session is 401; auth unreachable is 503, so the client keeps its token.
 */
export const requireUser = createMiddleware<SignedIn>(async (c, next) => {
  const token = BEARER.exec(c.req.header('Authorization') ?? '')?.[1];
  if (token === undefined) return c.text('sign-in required', 401);
  let user: SessionUser | null;
  try {
    user = await authStub(c.env).sessionUser(token);
  } catch {
    return c.text('auth unavailable', 503);
  }
  if (user === null) return c.text('sign-in required', 401);
  c.set('user', user);
  await next();
});
