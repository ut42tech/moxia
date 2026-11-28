import { exports } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';

const app = 'https://moxia.ut42tech.com';

describe('auth', () => {
  test('GET /api/health answers', async () => {
    const res = await exports.default.fetch('https://auth/api/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ service: 'auth', ok: true });
  });

  test('CORS allows a listed origin', async () => {
    const res = await exports.default.fetch('https://auth/api/health', {
      method: 'OPTIONS',
      headers: { Origin: app, 'Access-Control-Request-Method': 'GET' },
    });
    expect(res.headers.get('access-control-allow-origin')).toBe(app);
  });

  test('CORS does not allow an unlisted origin', async () => {
    const res = await exports.default.fetch('https://auth/api/health', {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' },
    });
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  test('GET /health is gone', async () => {
    const res = await exports.default.fetch('https://auth/health');
    expect(res.status).toBe(404);
  });

  test('unknown paths are 404', async () => {
    const res = await exports.default.fetch('https://auth/nope');
    expect(res.status).toBe(404);
  });
});
