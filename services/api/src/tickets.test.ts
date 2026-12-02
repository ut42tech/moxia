import { describe, expect, test } from 'vite-plus/test';
import { issueTicket, verifyTicket } from './tickets';

const secret = 's'.repeat(32);
const now = 1_000_000;
const user = { id: 'u1', name: '上原拓也' };

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

/** A ticket whose payload is `text`, correctly signed: the signature alone does not save it. */
async function signed(text: string): Promise<string> {
  const payload = base64url(new TextEncoder().encode(text));
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return `${payload}.${base64url(new Uint8Array(sig))}`;
}

describe('room tickets', () => {
  test('carry a Japanese name through a round trip', async () => {
    const ticket = await issueTicket(secret, user, 'r1', now);
    expect(await verifyTicket(secret, ticket, 'r1', now)).toEqual({
      userId: 'u1',
      name: '上原拓也',
      roomId: 'r1',
      exp: now + 60,
    });
  });

  test('are valid for 60 seconds and no longer', async () => {
    const ticket = await issueTicket(secret, user, 'r1', now);
    expect(await verifyTicket(secret, ticket, 'r1', now + 60)).not.toBeNull();
    expect(await verifyTicket(secret, ticket, 'r1', now + 61)).toBeNull();
  });

  test('are refused for another room', async () => {
    const ticket = await issueTicket(secret, user, 'r1', now);
    expect(await verifyTicket(secret, ticket, 'r2', now)).toBeNull();
  });

  test('are refused when signed with another secret', async () => {
    const ticket = await issueTicket('t'.repeat(32), user, 'r1', now);
    expect(await verifyTicket(secret, ticket, 'r1', now)).toBeNull();
  });

  test('are refused when the payload was changed', async () => {
    const ticket = await issueTicket(secret, user, 'r1', now);
    const [payload = '', sig] = ticket.split('.');
    const changed = `${payload.slice(0, -1)}${payload.endsWith('A') ? 'B' : 'A'}.${sig}`;
    expect(await verifyTicket(secret, changed, 'r1', now)).toBeNull();
  });

  test.each([
    ['empty', () => ''],
    ['no dot', () => 'abc'],
    ['not base64url', () => '!!!.!!!'],
    ['not JSON', () => signed('not json')],
    ['wrong shape', () => signed('{"userId":1}')],
    ['fractional exp', () => signed('{"userId":"u","name":"n","roomId":"r1","exp":1000000.5}')],
  ])('are refused when malformed: %s', async (_, make) => {
    expect(await verifyTicket(secret, await make(), 'r1', now)).toBeNull();
  });

  test.each([['s'.repeat(31)], [undefined as unknown as string]])(
    'need a secret of 32+ characters',
    async (bad) => {
      await expect(issueTicket(bad, user, 'r1', now)).rejects.toThrow(/TICKET_SECRET/);
      await expect(verifyTicket(bad, 'a.b', 'r1', now)).rejects.toThrow(/TICKET_SECRET/);
    },
  );
});
