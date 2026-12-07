import { describe, expect, test } from 'vite-plus/test';
import { inviteMessage } from './invite-email';

describe('inviteMessage', () => {
  const message = inviteMessage({
    to: 'a@example.com',
    name: '<b>上原</b>',
    inviteUrl: 'https://auth.moxia.dev/invite/abc',
    expiresAt: new Date('2026-12-15T15:10:00Z'),
  });

  test('has the link in both bodies and the expiry in JST', () => {
    expect(message.text).toContain('https://auth.moxia.dev/invite/abc');
    expect(message.html).toContain('href="https://auth.moxia.dev/invite/abc"');
    expect(message.text).toContain('2026年12月16日 0:10');
  });

  test('escapes the name in HTML', () => {
    expect(message.html).toContain('&lt;b&gt;上原&lt;/b&gt;');
    expect(message.html).not.toContain('<b>上原');
  });
});
