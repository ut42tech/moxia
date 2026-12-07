import { Hono } from 'hono';
import { z } from 'zod';
import { createAuth } from './auth';
import { CONSOLE_CLIENT_ID } from './auth-options';
import { ensureConsoleClient } from './console-client';
import { sendInviteEmail } from './invite-email';
import { InviteStore } from './invites';
import { hasPermission, operatorAuth, requirePermission, type OperatorEnv } from './operator-auth';
import { roles, statements, type Permission, type Role } from './permissions';
import { dismissOperator, setRole } from './roles';

/** What the operator sends to invite someone. The address is compared lowercased. */
const InviteRequest = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  name: z.string().trim().min(1).max(64),
  /** Also email the link to the address (ADR 0031); the link is returned either way. */
  sendEmail: z.boolean().default(false),
});

const RoleRequest = z.object({ role: z.enum(['operator', 'user']) });

/** An account as the console lists it. */
interface AccountRow {
  userId: string;
  name: string;
  email: string;
  createdAt: string;
  role: string | null;
  hasPasskey: number;
  inviteExpiresAt: number | null;
  inviteUsedAt: number | null;
}

async function hasPasskey(db: D1Database, userId: string): Promise<boolean> {
  return (
    (await db
      .prepare('select 1 from "passkey" where "userId" = ? limit 1')
      .bind(userId)
      .first()) !== null
  );
}

const asRole = (value: string | null | undefined): Role =>
  value === 'operator' ? 'operator' : 'user';

/** Every permission there is, for the machine. */
const everything: Permission = {
  account: [...statements.account],
  operator: [...statements.operator],
};

/**
 * The operator API: accounts, invites and roles. Callers are a user with the console's access
 * token, or the machine with the operator token (`pnpm invite`); see operator-auth.ts.
 */
export const operatorRoutes = new Hono<OperatorEnv>();

operatorRoutes.use('/api/operator/*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  return next();
});
operatorRoutes.use('/api/operator/*', operatorAuth());

operatorRoutes.get('/api/operator/me', async (c) => {
  const principal = c.get('principal');
  if (principal.kind === 'machine') {
    return c.json({ userId: null, name: null, permissions: everything });
  }
  const { internalAdapter } = await createAuth(c.env).$context;
  const user = await internalAdapter.findUserById(principal.userId);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const role = asRole((user as { role?: string | null }).role);
  return c.json({
    userId: user.id,
    name: user.name,
    permissions: roles[role].statements as Permission,
  });
});

/** The accounts, newest first, with their role, passkey and invite state. */
operatorRoutes.get(
  '/api/operator/accounts',
  requirePermission({ account: ['list'] }),
  async (c) => {
    const { results } = await c.env.DB.prepare(
      `select u."id" as userId, u."name" as name, u."email" as email, u."createdAt" as createdAt,
         u."role" as role,
         exists (select 1 from "passkey" p where p."userId" = u."id") as hasPasskey,
         i."expiresAt" as inviteExpiresAt, i."usedAt" as inviteUsedAt
       from "user" u left join "invite" i on i."userId" = u."id"
       order by u."createdAt" desc`,
    ).all<AccountRow>();
    const now = Date.now();
    return c.json({
      accounts: results.map((row) => ({
        userId: row.userId,
        name: row.name,
        email: row.email,
        createdAt: row.createdAt,
        state:
          row.hasPasskey === 1
            ? 'registered'
            : row.inviteExpiresAt !== null && row.inviteUsedAt === null && row.inviteExpiresAt > now
              ? 'invited'
              : 'no-invite',
        inviteExpiresAt:
          row.inviteExpiresAt === null ? null : new Date(row.inviteExpiresAt).toISOString(),
        role: asRole(row.role),
      })),
    });
  },
);

operatorRoutes.post(
  '/api/operator/invites',
  requirePermission({ account: ['invite'] }),
  async (c) => {
    const parsed = InviteRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
    const { email, name, sendEmail } = parsed.data;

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
    const emailed = sendEmail
      ? await sendInviteEmail(c.env.EMAIL, {
          to: email,
          name,
          inviteUrl,
          expiresAt: new Date(expiresAt),
        })
      : false;
    return c.json(
      { userId, inviteUrl, expiresAt: new Date(expiresAt).toISOString(), emailed },
      201,
    );
  },
);

operatorRoutes.put('/api/operator/accounts/:userId/role', async (c) => {
  // Before reading the body: someone who can neither appoint nor dismiss learns nothing.
  const principal = c.get('principal');
  const appoint: Permission = { operator: ['appoint'] };
  const dismiss: Permission = { operator: ['dismiss'] };
  const canAppoint = await hasPermission(c.env, principal, appoint);
  const canDismiss = await hasPermission(c.env, principal, dismiss);
  if (!canAppoint && !canDismiss) return c.json({ error: 'forbidden' }, 403);

  const parsed = RoleRequest.safeParse(await c.req.json().catch(() => undefined));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const { role } = parsed.data;
  if (!(role === 'operator' ? canAppoint : canDismiss)) {
    return c.json({ error: 'forbidden' }, 403);
  }

  const userId = c.req.param('userId');
  const { internalAdapter } = await createAuth(c.env).$context;
  const user = await internalAdapter.findUserById(userId);
  if (!user) return c.json({ error: 'not_found' }, 404);

  if (role === 'operator') {
    if (asRole((user as { role?: string | null }).role) !== 'operator') {
      if (!(await hasPasskey(c.env.DB, userId))) return c.json({ error: 'not_registered' }, 409);
      await setRole(c.env, userId, 'operator');
    }
  } else if ((await dismissOperator(c.env.DB, userId)) === 'last_operator') {
    return c.json({ error: 'last_operator' }, 409);
  }
  return c.json({ userId, role });
});

/**
 * Creates or updates the console's OAuth client for this mode (`pnpm console-client`). Machine
 * only: a user, whatever their role, cannot change who may sign in to the console.
 */
operatorRoutes.put('/api/operator/oauth-clients/console', async (c) => {
  if (c.get('principal').kind !== 'machine') return c.json({ error: 'forbidden' }, 403);
  const settings = {
    consoleOrigin: c.env.CONSOLE_ORIGIN,
    operatorResource: c.env.OPERATOR_RESOURCE,
  };
  await ensureConsoleClient(createAuth(c.env), settings);
  return c.json({
    clientId: CONSOLE_CLIENT_ID,
    redirectUri: new URL('/callback', settings.consoleOrigin).href,
    resource: settings.operatorResource,
  });
});
