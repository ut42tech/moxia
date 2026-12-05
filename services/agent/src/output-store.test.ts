import { env } from 'cloudflare:workers';
import { expect, test } from 'vite-plus/test';
import { OutputStore, type OutputRow } from './output-store';

const rowFor = (id: string, userId: string): OutputRow => ({
  id,
  userId,
  roomId: 'r1',
  kind: 'summary',
  status: 'done',
  text: 'まとめ',
  model: 'openai/test',
  requestedAt: 1000,
  completedAt: 2000,
});

test('write stores one row with every column', async () => {
  const row: OutputRow = { ...rowFor(crypto.randomUUID(), 'u1'), text: '## いまの話題\n予定' };
  await new OutputStore(env.DB).write(row);
  const stored = await env.DB.prepare('SELECT * FROM agent_outputs WHERE id = ?')
    .bind(row.id)
    .first();
  expect(stored).toEqual({
    id: row.id,
    user_id: 'u1',
    room_id: 'r1',
    kind: 'summary',
    status: 'done',
    text: '## いまの話題\n予定',
    model: 'openai/test',
    requested_at: 1000,
    completed_at: 2000,
  });
});

test('a request id is unique per user: another user may reuse it, the same user may not', async () => {
  const id = crypto.randomUUID();
  const store = new OutputStore(env.DB);
  await store.write(rowFor(id, 'u1'));
  await expect(store.write(rowFor(id, 'u2'))).resolves.toBeUndefined();
  await expect(store.write(rowFor(id, 'u1'))).rejects.toThrow();
});
