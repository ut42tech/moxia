import { env } from 'cloudflare:workers';
import { expect, test } from 'vite-plus/test';
import { ImageStore } from './image-store';

const store = () => new ImageStore(env.DB);

function started(userId: string, requestedAt = 1000) {
  return {
    id: crypto.randomUUID(),
    userId,
    roomId: 'r1',
    requestId: crypto.randomUUID(),
    model: 'gpt-image-test',
    requestedAt,
  };
}

test('start then finish done keeps the prompt and size', async () => {
  const row = started(crypto.randomUUID());
  await store().start(row);
  expect(await store().get(row.id)).toMatchObject({ status: 'pending', completedAt: null });
  const changed = await store().finish(row.id, {
    status: 'done',
    prompt: '赤い立方体',
    width: 1536,
    height: 1024,
    completedAt: 2000,
  });
  expect(changed).toBe(true);
  expect(await store().get(row.id)).toEqual({
    ...row,
    status: 'done',
    reason: null,
    prompt: '赤い立方体',
    width: 1536,
    height: 1024,
    completedAt: 2000,
  });
});

test('finish changes only a pending drawing', async () => {
  const row = started(crypto.randomUUID());
  await store().start(row);
  await store().finish(row.id, { status: 'error', reason: 'failed', prompt: '', completedAt: 2 });
  const again = await store().finish(row.id, {
    status: 'done',
    prompt: 'x',
    width: 1,
    height: 1,
    completedAt: 3,
  });
  expect(again).toBe(false);
  expect(await store().get(row.id)).toMatchObject({ status: 'error', reason: 'failed' });
});

test('inProgress counts only the user’s pending rows requested after since', async () => {
  const userId = crypto.randomUUID();
  await store().start(started(userId, 100));
  await store().start(started(userId, 500));
  await store().start(started(crypto.randomUUID(), 500));
  const done = started(userId, 600);
  await store().start(done);
  await store().finish(done.id, {
    status: 'error',
    reason: 'failed',
    prompt: '',
    completedAt: 700,
  });
  expect(await store().inProgress(userId, 200)).toBe(1);
  expect(await store().inProgress(userId, 0)).toBe(2);
});

test('get is null for an unknown id', async () => {
  expect(await store().get(crypto.randomUUID())).toBeNull();
});
