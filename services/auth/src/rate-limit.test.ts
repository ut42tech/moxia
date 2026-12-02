import { env, exports } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';

// Better Auth's limiter in production mode (tests use the production vars): counted in D1,
// keyed on the client IP that Cloudflare puts in `cf-connecting-ip`.

const host = 'https://moxia-auth.ut42tech.com';

function checkCode(ip: string) {
  return exports.default.fetch(`${host}/api/auth/device?user_code=ABCD-EFGH`, {
    headers: { Origin: host, 'cf-connecting-ip': ip },
  });
}

describe('rate limits', () => {
  test('the eleventh /device request in a minute from one IP gets 429', async () => {
    for (let i = 0; i < 10; i += 1) {
      expect((await checkCode('203.0.113.1')).status).not.toBe(429);
    }
    expect((await checkCode('203.0.113.1')).status).toBe(429);
  });

  test('another IP is not limited by the first', async () => {
    for (let i = 0; i < 11; i += 1) await checkCode('203.0.113.3');
    expect((await checkCode('203.0.113.4')).status).not.toBe(429);
  });

  test('counters are kept in D1', async () => {
    await checkCode('203.0.113.5');
    const row = await env.DB.prepare('select count(*) as n from "rateLimit"').first<{
      n: number;
    }>();
    expect(row?.n).toBeGreaterThan(0);
  });
});
