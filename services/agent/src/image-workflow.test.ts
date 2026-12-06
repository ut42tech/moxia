import { introspectWorkflow, runInDurableObject } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { expect, test, vi } from 'vite-plus/test';
import { FakeRoom } from '../test/fake-room';

const rowOf = (id: string) =>
  env.DB.prepare('SELECT status, reason, prompt, width, height FROM agent_images WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();

/** A real agent starting real Workflow instances; the steps' results are mocked. */
async function draw(room: FakeRoom) {
  const userId = crypto.randomUUID();
  const stub = exports.UserAgent.getByName(userId);
  await runInDurableObject(stub, (agent) => {
    agent.rooms = () => room;
  });
  await stub.drawImage({ roomId: crypto.randomUUID(), userId, requestId: crypto.randomUUID() });
  const pending = room.deliveries.at(-1)?.output;
  if (pending?.kind !== 'image' || pending.imageId === null) throw new Error('no drawing');
  return pending.imageId;
}

test('a drawing’s steps end with done reported to the agent', async () => {
  await using workflows = await introspectWorkflow(env.IMAGE_WORKFLOW);
  await workflows.modifyAll(async (m) => {
    await m.mockStepResult({ name: 'prompt' }, { text: '森の中の教室' });
    await m.mockStepResult({ name: 'generate-and-store' }, { width: 1536, height: 1024 });
  });
  const room = new FakeRoom();
  const imageId = await draw(room);

  await vi.waitFor(async () => expect(await rowOf(imageId)).toMatchObject({ status: 'done' }), {
    timeout: 10_000,
  });
  expect(await rowOf(imageId)).toEqual({
    status: 'done',
    reason: null,
    prompt: '森の中の教室',
    width: 1536,
    height: 1024,
  });
  expect(room.deliveries.at(-1)?.output).toMatchObject({ status: 'done', imageId });
});

test('with no conversation it reports no-conversation and draws nothing', async () => {
  await using workflows = await introspectWorkflow(env.IMAGE_WORKFLOW);
  await workflows.modifyAll(async (m) => {
    await m.mockStepResult({ name: 'prompt' }, { text: '' });
    await m.mockStepError({ name: 'generate-and-store' }, new Error('must not run'));
  });
  const imageId = await draw(new FakeRoom());
  await vi.waitFor(
    async () =>
      expect(await rowOf(imageId)).toMatchObject({ status: 'error', reason: 'no-conversation' }),
    { timeout: 10_000 },
  );
});

test('the generate step is tried twice at most, then the drawing fails', async () => {
  await using workflows = await introspectWorkflow(env.IMAGE_WORKFLOW);
  await workflows.modifyAll(async (m) => {
    await m.disableRetryDelays();
    await m.mockStepResult({ name: 'prompt' }, { text: '森' });
    await m.mockStepError({ name: 'generate-and-store' }, new Error('model down'), 2);
    await m.mockStepResult({ name: 'generate-and-store' }, { width: 1, height: 1 });
  });
  const imageId = await draw(new FakeRoom());
  await vi.waitFor(
    async () => expect(await rowOf(imageId)).toMatchObject({ status: 'error', reason: 'failed' }),
    { timeout: 10_000 },
  );
});
