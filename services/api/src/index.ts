import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { health } from './health';
import { images } from './images';
import { allowedOrigins } from './origins';
import { rooms } from './rooms';

/** The entry Worker (ADR 0010, 0016): every client calls this host. */
const app = new Hono<{ Bindings: Env }>();

app.use(
  '*',
  cors({ origin: (origin, c) => (allowedOrigins(c.env).includes(origin) ? origin : null) }),
);
app.route('/health', health);
app.route('/rooms', rooms);
app.route('/', images);

export default app;
