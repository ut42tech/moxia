import { describe, expect, test } from 'vite-plus/test';
import type { SignInClient } from './auth-client';
import { createSignInApi } from './sign-in';

function fakeClient(passkey: () => Promise<unknown>) {
  const calls: string[] = [];
  const client = {
    signIn: { passkey: async () => (calls.push('passkey'), passkey()) },
    signOut: async () => (calls.push('signOut'), { error: null }),
  } as unknown as SignInClient;
  return { client, calls };
}

describe('createSignInApi', () => {
  test('names the app only for a signed query of a known client', () => {
    const { client } = fakeClient(async () => ({}));
    const api = createSignInApi(client);
    expect(api.clientName(new URLSearchParams('client_id=console&sig=x'))).toBe('Moxia コンソール');
    expect(api.clientName(new URLSearchParams('client_id=console'))).toBeNull();
    expect(api.clientName(new URLSearchParams('client_id=other&sig=x'))).toBeNull();
  });

  test('takes the redirect the server returns and keeps the session for the exchange', async () => {
    const { client, calls } = fakeClient(async () => ({
      data: { redirect: true, url: 'https://console.moxia.dev/callback?code=abc' },
      error: null,
    }));
    const result = await createSignInApi(client).signIn();
    expect(result).toEqual({ ok: true, redirectTo: 'https://console.moxia.dev/callback?code=abc' });
    // auth ends the session when the console exchanges the code.
    expect(calls).toEqual(['passkey']);
  });

  test.each([
    ['an error', { data: null, error: { code: 'AUTH_CANCELLED' } }],
    ['a response without a redirect', { data: { user: {} }, error: null }],
    ['a redirect that is not http(s)', { data: { url: 'javascript:alert(1)' }, error: null }],
  ])('fails on %s and still signs out', async (_name, response) => {
    const { client, calls } = fakeClient(async () => response);
    const result = await createSignInApi(client).signIn();
    expect(result.ok).toBe(false);
    expect(calls).toEqual(['passkey', 'signOut']);
  });

  test('fails when the call throws', async () => {
    const { client, calls } = fakeClient(async () => {
      throw new Error('offline');
    });
    expect((await createSignInApi(client).signIn()).ok).toBe(false);
    expect(calls).toEqual(['passkey', 'signOut']);
  });
});
