import { env } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';
import { RoomLog } from './room-log';
import { RoomRecord } from './room-record';

describe('RoomLog', () => {
  const log = new RoomLog(env.DB);

  test('add writes one utterance of the room', async () => {
    const roomId = crypto.randomUUID();
    await new RoomRecord(env.DB).create({ id: roomId, createdBy: 'u1', createdAt: 1 });
    const id = crypto.randomUUID();
    await log.add({ id, roomId, userId: 'u1', startedAt: 1000, endedAt: 2500, text: 'こんにちは' });
    const row = await env.DB.prepare('SELECT * FROM utterances WHERE id = ?').bind(id).first();
    expect(row).toEqual({
      id,
      room_id: roomId,
      user_id: 'u1',
      started_at: 1000,
      ended_at: 2500,
      text: 'こんにちは',
    });
  });

  test('add rejects an utterance of a room that does not exist', async () => {
    const row = {
      id: crypto.randomUUID(),
      roomId: 'missing',
      userId: 'u1',
      startedAt: 1,
      endedAt: 2,
      text: 'x',
    };
    await expect(log.add(row)).rejects.toThrow();
  });

  test('latest returns the last utterances of the room, oldest first', async () => {
    const roomId = crypto.randomUUID();
    await new RoomRecord(env.DB).create({ id: roomId, createdBy: 'u1', createdAt: 1 });
    const other = crypto.randomUUID();
    await new RoomRecord(env.DB).create({ id: other, createdBy: 'u1', createdAt: 1 });
    const add = (room: string, startedAt: number, text: string) =>
      log.add({
        id: crypto.randomUUID(),
        roomId: room,
        userId: 'u1',
        startedAt,
        endedAt: startedAt + 1,
        text,
      });
    // Written out of order: the latest is by start time, not by insertion.
    await add(roomId, 2000, 'second');
    await add(roomId, 1000, 'first');
    await add(roomId, 3000, 'third');
    await add(other, 4000, 'elsewhere');
    expect((await log.latest(roomId, 2)).map((r) => r.text)).toEqual(['second', 'third']);
  });
});
