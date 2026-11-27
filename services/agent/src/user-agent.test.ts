import { exports } from 'cloudflare:workers';
import { expect, test } from 'vite-plus/test';

test('ping answers pong', async () => {
  expect(await exports.UserAgent.getByName('a1').ping()).toBe('pong');
});
