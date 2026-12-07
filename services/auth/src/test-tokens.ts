import { env, exports } from 'cloudflare:workers';
import { createAuth } from './auth';
import { CONSOLE_CLIENT_ID } from './auth-options';
import type { Role } from './permissions';

// Tests only: users, their session cookies, and access tokens minted the way the console gets
// them, through the server's own /oauth2/authorize and /oauth2/token with PKCE.

const host = 'https://auth.moxia.dev';

let users = 0;

/** A new user with the given role; returns the user's id. */
export async function createUser(role: Role, name = 'Test user'): Promise<string> {
  users += 1;
  const ctx = await createAuth(env).$context;
  const user = await ctx.internalAdapter.createUser(
    {
      email: `tokens-${users}-${crypto.randomUUID()}@example.com`,
      name,
      emailVerified: false,
      role,
    },
    { method: 'admin' },
  );
  return user.id;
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

/** A new session for the user: its raw token (bearer) and its signed cookie. */
export async function createSession(userId: string): Promise<{ token: string; cookie: string }> {
  const ctx = await createAuth(env).$context;
  const session = await ctx.internalAdapter.createSession(userId);
  const cookie = `${ctx.authCookies.sessionToken.name}=${await signed(session.token, env.BETTER_AUTH_SECRET)}`;
  return { token: session.token, cookie };
}

function base64url(bytes: ArrayBuffer | Uint8Array): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/gu, '-')
    .replace(/\//gu, '_')
    .replace(/=+$/u, '');
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
}

/**
 * The console's sign-in for this user, as its browser code would run it: authorize with a
 * session, then exchange the code. `ensureConsoleClient` must have run first.
 */
export async function consoleTokens(
  userId: string,
  resource: string = env.OPERATOR_RESOURCE,
): Promise<TokenResponse> {
  const { cookie } = await createSession(userId);
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)),
  );
  const redirectUri = new URL('/callback', env.CONSOLE_ORIGIN).href;

  const authorize = new URL('/api/auth/oauth2/authorize', host);
  for (const [name, value] of Object.entries({
    response_type: 'code',
    client_id: CONSOLE_CLIENT_ID,
    redirect_uri: redirectUri,
    scope: 'openid',
    state: crypto.randomUUID(),
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource,
  })) {
    authorize.searchParams.set(name, value);
  }
  const authorized = await exports.default.fetch(authorize, {
    headers: { Cookie: cookie },
    redirect: 'manual',
  });
  const location =
    authorized.headers.get('location') ??
    ((await authorized.json().catch(() => ({}))) as { url?: string }).url;
  const code = location ? new URL(location).searchParams.get('code') : null;
  if (!code) {
    throw new Error(`authorize gave no code: ${authorized.status} ${location ?? ''}`);
  }

  const token = await exports.default.fetch(`${host}/api/auth/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: CONSOLE_CLIENT_ID,
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
      resource,
    }),
  });
  if (!token.ok) throw new Error(`token: ${token.status} ${await token.text()}`);
  return (await token.json()) as TokenResponse;
}

/** Signs a JWT with the server's own key, for tokens the token endpoint would never issue. */
export async function signedJwt(payload: Record<string, unknown>): Promise<string> {
  const auth = createAuth(env);
  const { baseURL } = await auth.$context;
  // The jwt plugin's server call; auth.api's type does not list plugin endpoints.
  const api = auth.api as unknown as {
    signJWT(input: { body: { payload: Record<string, unknown> } }): Promise<{ token: string }>;
  };
  const { token } = await api.signJWT({ body: { payload: { iss: baseURL, ...payload } } });
  return token;
}
