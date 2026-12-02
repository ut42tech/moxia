import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import type { Origins } from './target';

/** The local OPERATOR_TOKEN, from `services/auth/.dev.vars` (`KEY=value` lines). */
export function localOperatorToken(): string {
  const file = new URL('../../services/auth/.dev.vars', import.meta.url);
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const match = /^OPERATOR_TOKEN=(.*)$/.exec(line.trim());
    if (match?.[1]) return match[1].replace(/^(['"])(.*)\1$/, '$2');
  }
  throw new Error('OPERATOR_TOKEN is not in services/auth/.dev.vars');
}

/** Invites someone like `services/auth/scripts/invite.ts` does; returns the invite link. */
export async function invite(
  origins: Origins,
  operatorToken: string,
  who: { email: string; name: string },
): Promise<string> {
  const res = await fetch(new URL('/api/operator/invites', origins.auth), {
    method: 'POST',
    headers: { authorization: `Bearer ${operatorToken}`, 'content-type': 'application/json' },
    body: JSON.stringify(who),
  });
  if (res.status !== 201) {
    throw new Error(`invite for ${who.email} refused: ${res.status} ${await res.text()}`);
  }
  const { inviteUrl } = (await res.json()) as { inviteUrl: string };
  return inviteUrl;
}

/** Opens an invite link on a page with a virtual authenticator and creates the passkey. */
export async function createPasskey(page: Page, inviteUrl: string): Promise<void> {
  await page.goto(inviteUrl);
  await page.getByRole('button', { name: 'パスキーを作成' }).click();
  await expect(page.getByRole('heading', { name: 'パスキーを作成しました' })).toBeVisible();
}
