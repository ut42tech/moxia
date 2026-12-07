import { env, exports } from 'cloudflare:workers';
import { beforeAll, describe, expect, test } from 'vite-plus/test';
import { authSettings, createAuth } from './auth';
import { authOptions } from './auth-options';
import { inviteRegistration, NO_INVITES } from './invite-registration';

// No admin endpoint answers over HTTP, whoever asks (design: "Operators"). Roles change only
// through Moxia's own routes. The endpoints are read from the configured plugins, so one a
// later plugin version adds under /admin/ is covered without editing this list.

const host = 'https://auth.moxia.dev';
const app = 'https://app.moxia.dev';

interface Endpoint {
  path?: string;
  options?: { method?: string | string[] };
}

/** Every endpoint the configured plugins mount under /admin/, with each of its methods. */
function adminEndpoints(): { method: string; path: string }[] {
  const options = authOptions(authSettings(env), env.DB, inviteRegistration(NO_INVITES));
  return (options.plugins ?? [])
    .flatMap((plugin) => Object.values((plugin.endpoints ?? {}) as Record<string, Endpoint>))
    .flatMap(({ path, options }) => {
      if (!path?.startsWith('/admin/')) return [];
      const declared = options?.method ?? 'GET';
      const methods = declared === '*' ? ['GET', 'POST'] : [declared].flat();
      // A sample value for each parameter, so the request names a concrete path.
      const concrete = path.replace(/:[^/]+/gu, 'sample');
      return methods.map((method) => ({ method, path: concrete }));
    });
}

/** The value Better Auth signs session cookies with (HMAC-SHA256, base64). */
async function signed(value: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return encodeURIComponent(`${value}.${btoa(String.fromCharCode(...new Uint8Array(mac)))}`);
}

let cookie = '';

beforeAll(async () => {
  const ctx = await createAuth(env).$context;
  const user = await ctx.internalAdapter.createUser(
    { email: 'admin-closed@example.com', name: 'Operator', emailVerified: false, role: 'operator' },
    { method: 'admin' },
  );
  const session = await ctx.internalAdapter.createSession(user.id);
  cookie = `${ctx.authCookies.sessionToken.name}=${await signed(session.token, env.BETTER_AUTH_SECRET)}`;
});

function call(method: string, path: string, json: unknown = {}) {
  const body = method === 'GET' || method === 'HEAD' ? undefined : JSON.stringify(json);
  return exports.default.fetch(`${host}${path}`, {
    method,
    headers: {
      Cookie: cookie,
      Origin: app,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body,
  });
}

describe('admin endpoints are closed', () => {
  test("the operator's session cookie is valid", async () => {
    const res = await call('GET', '/api/auth/get-session');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ user: { role: 'operator' } });
  });

  test('the configured plugins mount the admin endpoints', () => {
    const paths = adminEndpoints().map((e) => e.path);
    expect(paths).toContain('/admin/impersonate-user');
    expect(paths).toContain('/admin/set-role');
    expect(paths).toContain('/admin/oauth2/resources/sample/clients/sample');
  });

  test.for(adminEndpoints().map((e) => [e.method, e.path] as const))(
    '%s %s answers 404 to an operator',
    async ([method, path]) => {
      const res = await call(method, `/api/auth${path}`);
      expect(res.status).toBe(404);
    },
  );

  test.for([
    '/api/auth/admin/list-users/',
    '/api/auth//admin/list-users',
    '/api/auth/admin//list-users',
    '/api/auth/ADMIN/list-users',
    '/api/auth/%61dmin/list-users',
    '/api/auth/admin',
  ])('the variant %s answers 404 too', async (path) => {
    expect((await call('GET', path)).status).toBe(404);
  });
});

describe('OAuth clients and resources are managed only in code', () => {
  test('an operator cannot create an OAuth client', async () => {
    const res = await call('POST', '/api/auth/oauth2/create-client', {
      redirect_uris: ['https://elsewhere.example/callback'],
      token_endpoint_auth_method: 'none',
    });
    expect(res.status).toBe(401);
  });

  test('an operator cannot list OAuth clients', async () => {
    expect((await call('GET', '/api/auth/oauth2/get-clients')).status).toBe(401);
  });
});

describe('only /oauth2/token issues tokens', () => {
  test("the jwt plugin's /token answers 404", async () => {
    expect((await call('GET', '/api/auth/token')).status).toBe(404);
  });

  test('get-session hands out no JWT', async () => {
    const res = await call('GET', '/api/auth/get-session');
    expect(res.status).toBe(200);
    expect(res.headers.get('set-auth-jwt')).toBeNull();
  });
});
