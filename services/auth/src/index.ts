import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { allowedOrigins } from './origins';

// Empty for now: accounts, passkeys and device sign-in come with spec 0003 (ADR 0012).
const app = new Hono<{ Bindings: Env }>();

app.use(
  '*',
  cors({ origin: (origin, c) => (allowedOrigins(c.env).includes(origin) ? origin : null) }),
);

app.get('/health', (c) => c.json({ service: 'auth', ok: true }));

export default app;
