import { expect, type Page } from '@playwright/test';

/** What `GET /rooms` answers for each room (`RoomSummary` in `@moxia/protocol`). */
export type Room = { id: string; title: string | null; createdAt: number; lastActiveAt: number };

/** mr-web's session token on `page` (`TOKEN_KEY` in `apps/mr-web/src/session/device-session.ts`). */
export async function sessionToken(page: Page): Promise<string> {
  const token = await page.evaluate(() => localStorage.getItem('moxia.sessionToken'));
  if (token === null) throw new Error('the page is not signed in');
  return token;
}

/** The rooms as the signed-in user on `page` sees them, through api with mr-web's token. */
export async function listRooms(page: Page, api: string): Promise<Room[]> {
  const res = await page.request.get(`${api}/rooms`, {
    headers: { authorization: `Bearer ${await sessionToken(page)}` },
  });
  expect(res.status()).toBe(200);
  return ((await res.json()) as { rooms: Room[] }).rooms;
}

/**
 * The room's name in the list, as mr-web's `roomLabel` shows it: the title, or the creation
 * time in the page's time zone (the contexts use Asia/Tokyo).
 */
export function roomLabel(room: Room | undefined): string {
  if (room === undefined) throw new Error('no such room in the list');
  if (room.title !== null) return room.title;
  const parts = new Intl.DateTimeFormat('ja-JP', {
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Asia/Tokyo',
  }).formatToParts(room.createdAt);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';
  return `${part('month')}月${part('day')}日 ${part('hour')}:${part('minute')}`;
}

const wiring = (page: Page) => page.locator('pre', { hasText: 'participants:' });

/** Picks a room in the list by its label and waits until the scene has joined it. */
export async function enterRoom(page: Page, label: string): Promise<void> {
  await page.getByRole('button', { name: label, exact: true }).first().click();
  await expect(wiring(page)).toContainText(`room: ${label}`);
  await welcomedRoom(page);
}

/** The id of the room the scene joined, from the wiring view's `welcome from room <id>`. */
export async function welcomedRoom(page: Page): Promise<string> {
  const line = wiring(page);
  await expect(line).toContainText(/welcome from room [0-9a-f-]{36}/);
  const match = /welcome from room ([0-9a-f-]{36})/.exec((await line.textContent()) ?? '');
  return match?.[1] ?? '';
}

/** Who the wiring view lists as in the room, sorted; `[]` before the first update. */
export async function participants(page: Page): Promise<string[]> {
  const text = (await wiring(page).textContent()) ?? '';
  const value = /participants: (.*)$/m.exec(text)?.[1]?.trim() ?? '…';
  if (value === '…' || value.startsWith('disconnected')) return [];
  return value.split(', ').toSorted();
}

/** 「ルーム一覧へ」: back to the room list. */
export async function leaveRoom(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'ルーム一覧へ' }).click();
  await expect(page.getByText('としてサインインしています')).toBeVisible();
}
