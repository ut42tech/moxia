import { serve } from '@hono/node-server';
import { PROTOCOL_VERSION } from '@moxia/shared';
import { Hono } from 'hono';

const app = new Hono();

app.get('/health', (c) => c.json({ ok: true, protocol: PROTOCOL_VERSION }));

const port = Number(process.env.PORT ?? 8787);

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`moxia server listening on http://localhost:${info.port}`);
});
