import { env } from 'cloudflare:workers';
import { expect, test } from 'vite-plus/test';

test('ping answers pong', async () => {
  expect(await env.AGENT.getByName('a1').ping()).toBe('pong');
});
