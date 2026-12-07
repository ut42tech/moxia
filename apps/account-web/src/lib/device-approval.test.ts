import { oauthProviderClient } from '@better-auth/oauth-provider/client';
import { passkeyClient } from '@better-auth/passkey/client';
import { deviceAuthorizationClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { clientName, createDeviceApprovalApi, formatUserCode } from './device-approval';

const signalUnknownCredential = vi.fn<
  (options: { rpId: string; credentialId: string }) => Promise<void>
>(async () => {});

/** The browser's side of a passkey sign-in: WebAuthn answers with credential `orphan`. */
function stubWebAuthn() {
  vi.stubGlobal(
    'PublicKeyCredential',
    class {
      static signalUnknownCredential = signalUnknownCredential;
    },
  );
  const bytes = (text: string) => new TextEncoder().encode(text).buffer;
  const get = vi.fn<(options: CredentialRequestOptions) => Promise<unknown>>(async () => ({
    id: 'orphan',
    rawId: bytes('orphan'),
    type: 'public-key',
    authenticatorAttachment: 'platform',
    response: {
      authenticatorData: bytes('a'),
      clientDataJSON: bytes('c'),
      signature: bytes('s'),
      userHandle: bytes('u'),
    },
    getClientExtensionResults: () => ({}),
  }));
  // Only what @simplewebauthn/browser reads.
  vi.stubGlobal('navigator', { credentials: { get } });
  return get;
}

type Reply = { status: number; body: unknown };
type Handler = (path: string, init: RequestInit) => Reply;

const calls: { path: string; method: string; body: unknown }[] = [];

function api(handler: Handler) {
  const customFetchImpl = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const path = url.pathname.replace('/api/auth', '') + url.search;
    const method = init.method ?? (input instanceof Request ? input.method : 'GET');
    calls.push({
      path,
      method,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    const { status, body } = handler(path, init);
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  const client = createAuthClient({
    baseURL: 'https://auth.test',
    plugins: [passkeyClient(), deviceAuthorizationClient(), oauthProviderClient()],
    fetchOptions: { customFetchImpl },
  });
  return createDeviceApprovalApi(client);
}

const ok = (body: unknown): Reply => ({ status: 200, body });
const bad = (error: string): Reply => ({ status: 400, body: { error, error_description: error } });

afterEach(() => {
  calls.length = 0;
  signalUnknownCredential.mockClear();
  vi.unstubAllGlobals();
});

describe('DeviceApprovalApi', () => {
  test('claim maps pending with a client id to ok', async () => {
    const result = await api(() =>
      ok({ user_code: 'ABCDEFGH', status: 'pending', client_id: 'mr-web' }),
    ).claim('ABCD-EFGH');
    expect(result).toEqual({ ok: true, clientId: 'mr-web' });
    expect(calls[0]?.path).toBe('/device?user_code=ABCD-EFGH');
    expect(calls[0]?.method).toBe('GET');
  });

  test('claim maps a missing client id to taken', async () => {
    const result = await api(() => ok({ user_code: 'ABCDEFGH', status: 'pending' })).claim('x');
    expect(result).toEqual({ ok: false, reason: 'taken' });
  });

  test('claim maps a decided code to taken', async () => {
    const result = await api(() =>
      ok({ user_code: 'ABCDEFGH', status: 'approved', client_id: 'mr-web' }),
    ).claim('x');
    expect(result).toEqual({ ok: false, reason: 'taken' });
  });

  test('claim maps expired_token to expired and other errors to invalid', async () => {
    expect(await api(() => bad('expired_token')).claim('x')).toEqual({
      ok: false,
      reason: 'expired',
    });
    expect(await api(() => bad('invalid_request')).claim('x')).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  test('decide posts to approve or deny with the user code', async () => {
    const approval = api(() => ok({ success: true }));
    expect(await approval.decide('ABCD-EFGH', true)).toBe(true);
    expect(await approval.decide('ABCD-EFGH', false)).toBe(true);
    expect(calls.map((c) => [c.path, c.method, c.body])).toEqual([
      ['/device/approve', 'POST', { userCode: 'ABCD-EFGH' }],
      ['/device/deny', 'POST', { userCode: 'ABCD-EFGH' }],
    ]);
  });

  test('decide is false when the server refuses', async () => {
    expect(await api(() => ({ status: 403, body: {} })).decide('x', true)).toBe(false);
  });

  test('signOut swallows errors', async () => {
    await expect(api(() => ({ status: 500, body: {} })).signOut()).resolves.toBeUndefined();
  });

  test('signIn returns the account', async () => {
    stubWebAuthn();
    const result = await api((path) =>
      path.startsWith('/passkey/generate-authenticate-options')
        ? ok({ challenge: 'Y2hhbGxlbmdl', allowCredentials: [] })
        : ok({
            session: { id: 's' },
            user: { id: 'u', name: 'A', email: 'a@example.com' },
          }),
    ).signIn();
    expect(result).toEqual({ ok: true, name: 'A', email: 'a@example.com' });
  });

  test('signIn maps PASSKEY_NOT_FOUND to unknown-passkey and tells the browser', async () => {
    stubWebAuthn();
    const result = await api((path) =>
      path.startsWith('/passkey/generate-authenticate-options')
        ? ok({ challenge: 'Y2hhbGxlbmdl', allowCredentials: [] })
        : { status: 401, body: { code: 'PASSKEY_NOT_FOUND', message: 'Passkey not found' } },
    ).signIn();
    expect(result).toEqual({ ok: false, reason: 'unknown-passkey' });
    expect(signalUnknownCredential).toHaveBeenCalledWith({
      rpId: location.hostname,
      credentialId: 'orphan',
    });
  });

  test('signIn maps a cancelled prompt to cancelled', async () => {
    const get = stubWebAuthn();
    get.mockRejectedValueOnce(new DOMException('The operation was aborted.', 'NotAllowedError'));
    const result = await api(() =>
      ok({ challenge: 'Y2hhbGxlbmdl', allowCredentials: [] }),
    ).signIn();
    expect(result).toEqual({ ok: false, reason: 'cancelled' });
  });

  test('signIn maps other server errors to failed', async () => {
    stubWebAuthn();
    const result = await api((path) =>
      path.startsWith('/passkey/generate-authenticate-options')
        ? ok({ challenge: 'Y2hhbGxlbmdl', allowCredentials: [] })
        : { status: 400, body: { code: 'AUTHENTICATION_FAILED', message: 'no' } },
    ).signIn();
    expect(result).toEqual({ ok: false, reason: 'failed' });
  });
});

describe('formatting', () => {
  test('formatUserCode adds the hyphen and upper-cases', () => {
    expect(formatUserCode('abcdefgh')).toBe('ABCD-EFGH');
    expect(formatUserCode('ABCD-EFGH')).toBe('ABCD-EFGH');
    expect(formatUserCode(' abcd efgh ')).toBe('ABCD-EFGH');
  });

  test('clientName names mr-web', () => {
    expect(clientName('mr-web')).toBe('Moxia（ヘッドセット）');
    expect(clientName('other')).toBe('other');
  });
});
