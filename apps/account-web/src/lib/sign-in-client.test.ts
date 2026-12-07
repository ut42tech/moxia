import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { createSignInClient } from './auth-client';
import { createSignInApi } from './sign-in';

afterEach(() => vi.unstubAllGlobals());

const REDIRECT = 'https://console.test/callback?code=abc';

/** The real client against a stubbed network; `events` records the order of what happens. */
function setup({ signOutStatus }: { signOutStatus: number }) {
  const events: string[] = [];
  const bytes = (text: string) => new TextEncoder().encode(text).buffer;
  vi.stubGlobal('PublicKeyCredential', class {});
  vi.stubGlobal('navigator', {
    credentials: {
      get: async () => ({
        id: 'k',
        rawId: bytes('k'),
        type: 'public-key',
        authenticatorAttachment: 'platform',
        response: {
          authenticatorData: bytes('a'),
          clientDataJSON: bytes('c'),
          signature: bytes('s'),
          userHandle: bytes('u'),
        },
        getClientExtensionResults: () => ({}),
      }),
    },
  });
  const href = vi.spyOn(window.location, 'href', 'set').mockImplementation((url) => {
    events.push(`navigate ${url}`);
  });
  const customFetchImpl = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
    events.push(path.replace('/api/auth', ''));
    console.log('REQ', path, init.method);
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    if (path.endsWith('/generate-authenticate-options'))
      return json(200, { challenge: 'Y2g', rpId: 'auth.test', allowCredentials: [] });
    if (path.endsWith('/verify-authentication'))
      return json(200, { redirect: true, url: REDIRECT });
    if (path.endsWith('/sign-out'))
      return json(signOutStatus, signOutStatus === 200 ? { success: true } : { error: 'x' });
    void init;
    return json(404, {});
  };
  const client = createSignInClient({ customFetchImpl: customFetchImpl as typeof fetch });
  return { api: createSignInApi(client), events, href };
}

describe('the real sign-in client', () => {
  test('does not navigate itself; the redirect is returned after the sign-out', async () => {
    const { api, events, href } = setup({ signOutStatus: 200 });
    const result = await api.signIn();
    expect(result).toEqual({ ok: true, redirectTo: REDIRECT });
    expect(href).not.toHaveBeenCalled();
    expect(events.at(-1)).toBe('/sign-out');
  });

  test('a failed sign-out is a failed sign-in, with no navigation', async () => {
    const { api, events, href } = setup({ signOutStatus: 400 });
    expect((await api.signIn()).ok).toBe(false);
    expect(href).not.toHaveBeenCalled();
    expect(events.some((event) => event.startsWith('navigate'))).toBe(false);
  });
});
