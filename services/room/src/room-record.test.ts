import { env } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';
import { RoomRecord } from './room-record';

const row = (id: string) =>
  env.DB.prepare('SELECT * FROM rooms WHERE id = ?').bind(id).first<Record<string, unknown>>();

describe('RoomRecord', () => {
  const record = new RoomRecord(env.DB);

  test('create inserts an untitled room, active since its creation', async () => {
    const id = crypto.randomUUID();
    await record.create({ id, createdBy: 'u1', createdAt: 1000 });
    expect(await row(id)).toEqual({
      id,
      title: null,
      created_by: 'u1',
      created_at: 1000,
      last_active_at: 1000,
    });
  });

  test('create with an existing id rejects and keeps the first room', async () => {
    const id = crypto.randomUUID();
    await record.create({ id, createdBy: 'u1', createdAt: 1000 });
    await expect(record.create({ id, createdBy: 'u2', createdAt: 2000 })).rejects.toThrow();
    expect(await row(id)).toMatchObject({ created_by: 'u1', created_at: 1000 });
  });

  test('rename sets the title', async () => {
    const id = crypto.randomUUID();
    await record.create({ id, createdBy: 'u1', createdAt: 1000 });
    await record.rename(id, '研究室');
    expect(await row(id)).toMatchObject({ title: '研究室' });
  });

  test('touch sets last_active_at and nothing else', async () => {
    const id = crypto.randomUUID();
    await record.create({ id, createdBy: 'u1', createdAt: 1000 });
    await record.touch(id, 5000);
    expect(await row(id)).toEqual({
      id,
      title: null,
      created_by: 'u1',
      created_at: 1000,
      last_active_at: 5000,
    });
  });
});
