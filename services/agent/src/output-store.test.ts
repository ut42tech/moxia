import { env } from 'cloudflare:workers';
import { expect, test } from 'vite-plus/test';
import { OutputStore, type OutputRow } from './output-store';

test('write stores one row with every column', async () => {
  const row: OutputRow = {
    id: crypto.randomUUID(),
    userId: 'u1',
    roomId: 'r1',
    kind: 'summary',
    status: 'done',
    text: '## いまの話題\n予定',
    model: 'openai/test',
    requestedAt: 1000,
    completedAt: 2000,
  };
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
