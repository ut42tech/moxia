import { Hono } from 'hono';
import { InviteStore } from './invites';

/**
 * The invite page looks an invite up by the token in its link before registering a passkey
 * (spec 0003). Creating invites is an operator route (operator-routes.ts).
 */
export const inviteRoutes = new Hono<{ Bindings: Env }>();

// No auth: the token is the credential.
inviteRoutes.get('/api/invites/:token', async (c) => {
  c.header('Cache-Control', 'no-store');
  const open = await new InviteStore(c.env.DB).findOpen(c.req.param('token'));
  if (!open) return c.json({ error: 'invite_not_found' }, 404);
  return c.json({ name: open.name, email: open.email });
});
