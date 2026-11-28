import { Hono } from 'hono';
import { z } from 'zod';
import { createAuth } from './auth';
import { InviteStore } from './invites';

/** What the operator sends to invite someone. The address is compared lowercased. */
const InviteRequest = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  name: z.string().trim().min(1).max(64),
});

async function sha256(text: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
}

/**
 * Whether the request carries the operator token: null when the Worker has no usable token,
 * so the route is refused whatever the request sends. Env types the secret as a string, but
 * it is undefined when it was never set.
 */
async function hasOperatorToken(
  env: Env,
  authorization: string | undefined,
): Promise<boolean | null> {
  const expected: unknown = env.OPERATOR_TOKEN;
  if (typeof expected !== 'string' || expected.length < 32) return null;
  const given = /^Bearer (.+)$/u.exec(authorization ?? '')?.[1];
  if (given === undefined) return false;
  // Comparing digests keeps the lengths equal, which timingSafeEqual requires.
  return crypto.subtle.timingSafeEqual(await sha256(given), await sha256(expected));
}

async function hasPasskey(db: D1Database, userId: string): Promise<boolean> {
  return (
    (await db
      .prepare('select 1 from "passkey" where "userId" = ? limit 1')
      .bind(userId)
      .first()) !== null
  );
}

/**
 * Invites (spec 0003): the operator creates one with `pnpm invite`, and the invite page looks
 * it up by the token in its link before registering a passkey.
 */
export const inviteRoutes = new Hono<{ Bindings: Env }>();

inviteRoutes.post('/api/operator/invites', async (c) => {
  const authorized = await hasOperatorToken(c.env, c.req.header('authorization'));
  if (authorized === null) return c.json({ error: 'operator_disabled' }, 503);
  if (!authorized) return c.json({ error: 'unauthorized' }, 401);

  const parsed = InviteRequest.safeParse(await c.req.json().catch(() => undefined));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const { email, name } = parsed.data;

  const { internalAdapter } = await createAuth(c.env).$context;
  const found = await internalAdapter.findUserByEmail(email);
  let userId: string;
  if (found) {
    userId = found.user.id;
    if (await hasPasskey(c.env.DB, userId)) return c.json({ error: 'has_passkey' }, 409);
    if (found.user.name !== name) await internalAdapter.updateUser(userId, { name });
  } else {
    const user = await internalAdapter.createUser(
      { email, name, emailVerified: false },
      { method: 'admin' },
    );
    userId = user.id;
  }

  const { token, expiresAt } = await new InviteStore(c.env.DB).issue(userId);
  const inviteUrl = new URL(`/invite/${token}`, c.env.BETTER_AUTH_URL).href;
  c.header('Cache-Control', 'no-store');
  return c.json({ userId, inviteUrl, expiresAt: new Date(expiresAt).toISOString() }, 201);
});

// No auth: the token is the credential.
inviteRoutes.get('/api/invites/:token', async (c) => {
  c.header('Cache-Control', 'no-store');
  const open = await new InviteStore(c.env.DB).findOpen(c.req.param('token'));
  if (!open) return c.json({ error: 'invite_not_found' }, 404);
  return c.json({ name: open.name, email: open.email });
});
