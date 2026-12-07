// Sign-in for the operator console: OAuth 2.1 authorization code + PKCE (S256) against the
// auth Worker. A public client, no refresh token. The access token (a JWT, because `resource`
// is sent at both authorize and token) lives in sessionStorage only. No DOM beyond
// sessionStorage and location.

const CLIENT_ID = 'console';
const AUTH_BASE_PATH = '/api/auth';

const PENDING_KEY = 'console.signin';
const TOKEN_KEY = 'console.token';

type Pending = { state: string; verifier: string; returnTo: string };
type Stored = { token: string; expiresAt: number };

// A token this close to expiry is treated as expired, so a request does not race it.
const EXPIRY_MARGIN_MS = 30_000;

// Only a path on this origin. Browsers drop ASCII tab, newline and CR from a URL and treat a
// backslash as a slash, so `//`, `/\`, `/<tab>/` and the like all point at another host.
function safeReturnTo(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/')) return '/';
  const second = value.replace(/[\t\n\r]/g, '').charAt(1);
  return second === '/' || second === '\\' ? '/' : value;
}

function config() {
  return {
    authOrigin: import.meta.env.VITE_AUTH_ORIGIN as string,
    resource: import.meta.env.VITE_OPERATOR_RESOURCE as string,
    redirectUri: `${location.origin}/callback`,
  };
}

function endpoint(name: 'authorize' | 'token' | 'revoke'): string {
  return `${config().authOrigin}${AUTH_BASE_PATH}/oauth2/${name}`;
}

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomString(byteLength: number): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(byteLength)));
}

async function challengeOf(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

function readJson<T>(key: string): T | null {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function beginSignIn(returnTo = '/'): Promise<void> {
  const { resource, redirectUri } = config();
  const verifier = randomString(32); // 43 characters
  const pending: Pending = { state: randomString(16), verifier, returnTo: safeReturnTo(returnTo) };
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));

  const url = new URL(endpoint('authorize'));
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: redirectUri,
    code_challenge: await challengeOf(verifier),
    code_challenge_method: 'S256',
    resource,
    state: pending.state,
    // Always the passkey: a session left on the auth host (an abandoned sign-in) must not
    // sign the console in by itself.
    prompt: 'login',
  }).toString();
  location.assign(url.toString());
}

export async function completeSignIn(url: URL): Promise<{ returnTo: string }> {
  const pending = readJson<Pending>(PENDING_KEY);
  sessionStorage.removeItem(PENDING_KEY); // one use, whatever happens next
  if (!pending || url.searchParams.get('state') !== pending.state) {
    throw new Error('Sign-in state does not match');
  }
  const error = url.searchParams.get('error');
  if (error) throw new Error(`Sign-in failed: ${error}`);
  const code = url.searchParams.get('code');
  if (!code) throw new Error('Sign-in response has no code');

  const { resource, redirectUri } = config();
  const response = await fetch(endpoint('token'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: CLIENT_ID,
      redirect_uri: redirectUri,
      code_verifier: pending.verifier,
      resource,
    }).toString(),
  });
  if (!response.ok) throw new Error(`Token request failed (${response.status})`);
  const body = (await response.json()) as { access_token?: string; expires_in?: number };
  if (!body.access_token || typeof body.expires_in !== 'number') {
    throw new Error('Token response is incomplete');
  }
  const stored: Stored = {
    token: body.access_token,
    expiresAt: Date.now() + body.expires_in * 1000,
  };
  sessionStorage.setItem(TOKEN_KEY, JSON.stringify(stored));
  return { returnTo: safeReturnTo(pending.returnTo) };
}

export function accessToken(): string | null {
  const stored = readJson<Stored>(TOKEN_KEY);
  if (
    !stored ||
    typeof stored.token !== 'string' ||
    typeof stored.expiresAt !== 'number' ||
    Date.now() >= stored.expiresAt - EXPIRY_MARGIN_MS
  ) {
    return null;
  }
  return stored.token;
}

export async function signOut(): Promise<void> {
  const token = accessToken();
  try {
    if (token) {
      await fetch(endpoint('revoke'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token, client_id: CLIENT_ID }).toString(),
      });
    }
  } catch {
    // Offline or refused: the token expires within the hour anyway.
  } finally {
    sessionStorage.clear();
  }
}
