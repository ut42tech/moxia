import { describe, expect, it, vi } from 'vite-plus/test';
import { operatorApi } from './operator-api';

function stub(status: number, body: unknown = {}) {
  const fn = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('operatorApi', () => {
  it('sends the bearer token and returns me', async () => {
    const fn = stub(200, { userId: 'u1', name: 'A', permissions: { account: ['list'] } });
    const result = await operatorApi('tok').me();
    expect(result).toEqual({
      ok: true,
      value: { userId: 'u1', name: 'A', permissions: { account: ['list'] } },
    });
    const [url, init] = fn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/operator/me');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('unwraps the accounts list', async () => {
    stub(200, { accounts: [{ userId: 'u1' }] });
    expect(await operatorApi('t').accounts()).toEqual({ ok: true, value: [{ userId: 'u1' }] });
  });

  it('posts an invite', async () => {
    const fn = stub(201, { userId: 'u', inviteUrl: 'x', expiresAt: 'y', emailed: true });
    const result = await operatorApi('t').invite({ email: 'a@b.c', name: 'A', sendEmail: true });
    expect(result.ok).toBe(true);
    const [url, init] = fn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/operator/invites');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ email: 'a@b.c', name: 'A', sendEmail: true });
  });

  it('puts a role', async () => {
    const fn = stub(200, { userId: 'u 1', role: 'operator' });
    await operatorApi('t').setRole('u 1', 'operator');
    const [url, init] = fn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/operator/accounts/u%201/role');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body as string)).toEqual({ role: 'operator' });
  });

  it.each([
    [401, {}, 'unauthorized'],
    [403, {}, 'forbidden'],
    [404, {}, 'not-found'],
    [409, { error: 'has_passkey' }, 'has-passkey'],
    [409, { error: 'last_operator' }, 'last-operator'],
    [409, { error: 'not_registered' }, 'not-registered'],
    [400, {}, 'invalid'],
    [500, {}, 'failed'],
  ])('maps %i %j to %s', async (status, body, error) => {
    stub(status, body);
    expect(await operatorApi('t').me()).toEqual({ ok: false, error });
  });

  it('maps a network failure to failed', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('offline');
      }),
    );
    expect(await operatorApi('t').me()).toEqual({ ok: false, error: 'failed' });
  });
});
