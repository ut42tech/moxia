import { env, exports } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';
import { oauthCorsPaths } from './oauth-cors';
import { allowedOrigins } from './origins';

const console_ = env.CONSOLE_ORIGIN;

function preflight(path: string, origin: string = console_, headers = 'content-type') {
  return exports.default.fetch(`https://auth${path}`, {
    method: 'OPTIONS',
    headers: {
      Origin: origin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': headers,
    },
  });
}

describe('CORS for the console', () => {
  test('the OAuth endpoints answer a preflight from the console origin, without credentials', async () => {
    for (const path of oauthCorsPaths) {
      const res = await preflight(path);
      expect(res.headers.get('access-control-allow-origin'), path).toBe(console_);
      expect(res.headers.get('access-control-allow-credentials'), path).toBeNull();
      expect(res.headers.get('access-control-allow-headers'), path).toContain('content-type');
    }
    expect(oauthCorsPaths).toContain('/api/auth/oauth2/token');
    expect(oauthCorsPaths).toContain('/api/auth/oauth2/revoke');
  });

  test('the token endpoint does not allow another origin', async () => {
    const res = await preflight('/api/auth/oauth2/token', 'https://evil.example');
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  test('other endpoints do not allow the console origin', async () => {
    for (const path of [
      '/api/auth/passkey/generate-authenticate-options',
      '/api/auth/get-session',
      '/api/health',
    ]) {
      const res = await preflight(path);
      expect(res.headers.get('access-control-allow-origin'), path).toBeNull();
    }
  });

  test('a listed app origin still works on the general routes', async () => {
    const res = await preflight('/api/auth/get-session', 'https://app.moxia.dev');
    expect(res.headers.get('access-control-allow-origin')).toBe('https://app.moxia.dev');
  });

  test('trusted origins do not contain the console origin', () => {
    expect(allowedOrigins(env)).not.toContain(console_);
  });
});
