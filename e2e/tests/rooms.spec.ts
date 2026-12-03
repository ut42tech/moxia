import { expect, test } from '@playwright/test';
import {
  enterRoom,
  leaveRoom,
  listRooms,
  participants,
  roomLabel,
  welcomedRoom,
} from '../src/rooms';
import { originsFor, targetName } from '../src/target';
import { closePair, consoleErrors, signedInPair, type Fixture } from '../src/users';

const target = targetName(process.env);
const origins = originsFor(target);

test.afterEach(async ({}, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus && consoleErrors.length > 0) {
    await testInfo.attach('console errors', { body: consoleErrors.join('\n') });
  }
});

/** The rooms checks once done by hand (spec 0002, the rooms design's Goals), for two users. */
test('two users share a room, and only that room', async ({ browser }) => {
  // Two sign-ins and seven steps: against production it takes about 90 s, the default.
  test.setTimeout(180_000);
  const run = Date.now().toString(36);
  const pair: Fixture = await signedInPair(browser, origins, target, run);
  const { a, b } = pair;
  const devices = [a.deviceRequests, b.deviceRequests];
  const sameNames = [a.name, b.name].toSorted();

  try {
    let firstId = '';
    let firstLabel = '';

    await test.step('1. a room one user creates is in the other user’s list', async () => {
      if (pair.rooms === null) {
        await a.page.getByRole('button', { name: '新しいルーム' }).click();
        firstId = await welcomedRoom(a.page);
        await leaveRoom(a.page);
      } else {
        firstId = pair.rooms.first;
      }
      await b.page.reload();
      const ids = (await listRooms(b.page, origins.api)).map((room) => room.id);
      expect(ids).toContain(firstId);
      if (pair.rooms !== null) expect(ids).toContain(pair.rooms.second);
    });

    await test.step('2. a rename shows for the other user; an empty name is refused', async () => {
      firstLabel = target === 'local' ? `e2e rename ${run}` : `e2e ${new Date().toISOString()}`;
      const before = (await listRooms(a.page, origins.api)).find((room) => room.id === firstId);
      // An untitled room shows its creation minute, which another room may share; the list is
      // newest first, so the first match is the room just created. The API check below
      // proves the right room was renamed.
      const row = a.page
        .getByRole('listitem')
        .filter({ has: a.page.getByRole('button', { name: roomLabel(before), exact: true }) })
        .first();
      await row.getByRole('button', { name: '名前を変更' }).click();
      await a.page.getByLabel('ルームの名前').fill(firstLabel);
      await a.page.getByRole('button', { name: '保存' }).click();
      await expect(a.page.getByRole('button', { name: firstLabel, exact: true })).toBeVisible();
      const after = (await listRooms(a.page, origins.api)).find((room) => room.id === firstId);
      expect(after?.title).toBe(firstLabel);

      await b.page.reload();
      await expect(b.page.getByRole('button', { name: firstLabel, exact: true })).toBeVisible();

      const renamed = a.page.getByRole('listitem').filter({
        has: a.page.getByRole('button', { name: firstLabel, exact: true }),
      });
      await renamed.getByRole('button', { name: '名前を変更' }).click();
      await a.page.getByLabel('ルームの名前').fill('');
      await a.page.getByRole('button', { name: '保存' }).click();
      await expect(a.page.getByText('名前は1〜80文字の1行にしてください')).toBeVisible();
      await a.page.getByRole('button', { name: 'キャンセル' }).click();
    });

    await test.step('6a. the room list has no delete action', async () => {
      await expect(a.page.getByRole('button', { name: /削除|delete/i })).toHaveCount(0);
      await expect(a.page.getByRole('link', { name: /削除|delete/i })).toHaveCount(0);
    });

    await test.step('3. two users in the same room see each other', async () => {
      await enterRoom(a.page, firstLabel);
      await enterRoom(b.page, firstLabel);
      await expect.poll(() => participants(a.page)).toEqual(sameNames);
      await expect.poll(() => participants(b.page)).toEqual(sameNames);
    });

    await test.step('6b. the room has no delete action', async () => {
      await expect(a.page.getByRole('button', { name: /削除|delete/i })).toHaveCount(0);
    });

    await test.step('4. users in different rooms do not see each other', async () => {
      await leaveRoom(b.page);
      if (pair.rooms === null) {
        await b.page.getByRole('button', { name: '新しいルーム' }).click();
      } else {
        const second = (await listRooms(b.page, origins.api)).find(
          (room) => room.id === pair.rooms?.second,
        );
        await enterRoom(b.page, roomLabel(second));
      }
      expect(await welcomedRoom(b.page)).not.toBe(firstId);
      await expect.poll(() => participants(b.page)).toEqual([b.name]);
      await expect.poll(() => participants(a.page)).toEqual([a.name]);
    });

    await test.step('5. rejoining is the same room, with both users again', async () => {
      await leaveRoom(b.page);
      await enterRoom(b.page, firstLabel);
      expect(await welcomedRoom(b.page)).toBe(firstId);
      await expect.poll(() => participants(a.page)).toEqual(sameNames);
      await expect.poll(() => participants(b.page)).toEqual(sameNames);
    });

    await test.step('7. a reload opens the same room again; leaving forgets it', async () => {
      await a.page.reload();
      expect(await welcomedRoom(a.page)).toBe(firstId);
      expect(new URL(a.page.url()).searchParams.get('room')).toBe(firstId);
      await expect.poll(() => participants(a.page)).toEqual(sameNames);
      await leaveRoom(a.page);
      expect(new URL(a.page.url()).searchParams.get('room')).toBeNull();
    });

    await test.step('the run stays well under production’s /device limit (10 a minute)', () => {
      const requests = devices.reduce((sum, read) => sum + read(), 0);
      test.info().annotations.push({ type: 'device requests', description: String(requests) });
      // One approval per sign-in; counted from before the sign-ins.
      expect(requests).toBeGreaterThanOrEqual(2);
      expect(requests).toBeLessThanOrEqual(4);
    });
  } finally {
    await closePair(pair);
  }
});
