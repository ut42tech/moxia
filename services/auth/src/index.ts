import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { createAuth } from './auth';
import { removeExpired } from './cleanup';
import { inviteRoutes } from './invite-routes';
import { oauthCors, oauthCorsPaths } from './oauth-cors';
import { operatorRoutes } from './operator-routes';
import { allowedOrigins } from './origins';

// Better Auth with passkeys and device sign-in, no passwords (ADR 0012), and invites: the
// operator creates them, and a first passkey needs one (spec 0003). account-web's
// `/invite/$token` page uses them, and its `/device` page approves mr-web's device codes.
const app = new Hono<{ Bindings: Env }>();

// The console's origin is allowed on the OAuth endpoints only. This runs before the general
// CORS below, and answers the preflight itself.
for (const path of oauthCorsPaths) {
  app.use(path, (c, next) => oauthCors(c.env)(c, next));
}

app.use(
  '*',
  cors({ origin: (origin, c) => (allowedOrigins(c.env).includes(origin) ? origin : null) }),
);

app.get('/api/health', (c) => c.json({ service: 'auth', ok: true }));

// Every admin endpoint is closed over HTTP, for any method: the admin plugin's and the OAuth
// server's /admin/oauth2/*. Several have path parameters, which Better Auth's exact-match
// `disabledPaths` cannot name. Operators use Moxia's own /api/operator routes.
app.use('/api/auth/*', async (c, next) => {
  const path = c.req.path.replace(/\/{2,}/gu, '/').toLowerCase();
  if (path === '/api/auth/admin' || path.startsWith('/api/auth/admin/')) {
    return c.text('Not Found', 404);
  }
  return next();
});
app.on(['GET', 'POST'], '/api/auth/*', (c) => createAuth(c.env).handler(c.req.raw));
app.route('/', inviteRoutes);
app.route('/', operatorRoutes);

export default {
  fetch: app.fetch,
  // The cron trigger in cloudflare.config.ts: once a day.
  scheduled(_controller, env, ctx) {
    ctx.waitUntil(removeExpired(env, new Date()));
  },
} satisfies ExportedHandler<Env>;
export { AuthService } from './auth-service';
