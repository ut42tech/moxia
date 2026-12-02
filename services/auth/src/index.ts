import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { createAuth } from './auth';
import { removeExpired } from './cleanup';
import { inviteRoutes } from './invite-routes';
import { allowedOrigins } from './origins';

// Better Auth with passkeys and device sign-in, no passwords (ADR 0012), and invites: the
// operator creates them, and a first passkey needs one (spec 0003). account-web's
// `/invite/$token` page uses them, and its `/device` page approves mr-web's device codes.
const app = new Hono<{ Bindings: Env }>();

app.use(
  '*',
  cors({ origin: (origin, c) => (allowedOrigins(c.env).includes(origin) ? origin : null) }),
);

app.get('/api/health', (c) => c.json({ service: 'auth', ok: true }));
app.on(['GET', 'POST'], '/api/auth/*', (c) => createAuth(c.env).handler(c.req.raw));
app.route('/', inviteRoutes);

export default {
  fetch: app.fetch,
  // The cron trigger in cloudflare.config.ts: once a day.
  scheduled(_controller, env, ctx) {
    ctx.waitUntil(removeExpired(env, new Date()));
  },
} satisfies ExportedHandler<Env>;
export { AuthService } from './auth-service';
