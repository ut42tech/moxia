import { Hono } from 'hono';
import { z } from 'zod';
import { createAuth } from './auth';
import { InviteStore } from './invites';
import { isOperatorToken } from './operator-auth';

/** What the operator sends to invite someone. The address is compared lowercased. */
const InviteRequest = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  name: z.string().trim().min(1).max(64),
});

/** Whether the request carries the operator token; null when the Worker has none. */
async function hasOperatorToken(
  env: Env,
  authorization: string | undefined,
): Promise<boolean | null> {
  const given = /^Bearer (.+)$/u.exec(authorization ?? '')?.[1];
  const usable = await isOperatorToken(env, given ?? '');
  return usable === null ? null : given !== undefined && usable;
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
