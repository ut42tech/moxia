import { IMAGE_IN_PROGRESS_MS, MAX_DRAWINGS_IN_PROGRESS, type ImageOutput } from '@moxia/protocol';
import { runInDurableObject } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { describe, expect, test, vi } from 'vite-plus/test';
import { FakeRoom } from '../test/fake-room';
import type { ImageParams } from './image-workflow';

/** A user's agent wired to `room`, whose workflows are recorded instead of run. */
async function agentWith(room: FakeRoom, opts: { failStart?: Error } = {}) {
  const userId = crypto.randomUUID();
  const stub = exports.UserAgent.getByName(userId);
  const started: ImageParams[] = [];
  const clock = { now: 10_000_000 };
  await runInDurableObject(stub, (agent) => {
    agent.rooms = () => room;
    agent.now = () => clock.now;
    agent.startWorkflow = async (params) => {
      if (opts.failStart !== undefined) throw opts.failStart;
      started.push(params);
    };
  });
  const roomId = crypto.randomUUID();
  const request = () => ({ roomId, userId, requestId: crypto.randomUUID() });
  return { stub, userId, roomId, request, started, clock };
}

const imageOutputs = (room: FakeRoom) =>
  room.deliveries.map((d) => d.output).filter((o): o is ImageOutput => o.kind === 'image');

const rowOf = (id: string) =>
  env.DB.prepare('SELECT * FROM agent_images WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();

describe('drawImage (spec 0011)', () => {
  test('records pending, starts one workflow, and delivers pending with the image id', async () => {
    const room = new FakeRoom();
    const { stub, userId, roomId, request, started } = await agentWith(room);
    const req = request();
    await stub.drawImage(req);

    expect(started).toHaveLength(1);
    const { imageId } = started[0] as ImageParams;
    expect(started[0]).toEqual({ imageId, userId, roomId, requestId: req.requestId });
    expect(await rowOf(imageId)).toMatchObject({
      user_id: userId,
      room_id: roomId,
      request_id: req.requestId,
      status: 'pending',
    });
    expect(room.deliveries).toEqual([
      {
        roomId,
        userId,
        output: {
          requestId: req.requestId,
          kind: 'image',
          status: 'pending',
          imageId,
          reason: null,
        },
      },
    ]);
  });

  test('the 11th drawing in progress is refused with reason busy and starts nothing', async () => {
    const room = new FakeRoom();
    const { stub, request, started } = await agentWith(room);
    for (let i = 0; i < MAX_DRAWINGS_IN_PROGRESS; i++) await stub.drawImage(request());
    expect(started).toHaveLength(10);

    const eleventh = request();
    await stub.drawImage(eleventh);
    expect(started).toHaveLength(10);
    expect(imageOutputs(room).at(-1)).toEqual({
      requestId: eleventh.requestId,
      kind: 'image',
      status: 'error',
      imageId: null,
      reason: 'busy',
    });
  });

  test('drawings asked for at the same moment never pass the limit', async () => {
    const room = new FakeRoom();
    const { stub, request, started } = await agentWith(room);
    await Promise.all(Array.from({ length: 14 }, () => stub.drawImage(request())));
    expect(started).toHaveLength(MAX_DRAWINGS_IN_PROGRESS);
    expect(imageOutputs(room).filter((o) => o.reason === 'busy')).toHaveLength(4);
  });

  test('an in-progress drawing older than IMAGE_IN_PROGRESS_MS no longer counts', async () => {
    const room = new FakeRoom();
    const { stub, request, started, clock } = await agentWith(room);
    for (let i = 0; i < MAX_DRAWINGS_IN_PROGRESS; i++) await stub.drawImage(request());
    clock.now += IMAGE_IN_PROGRESS_MS + 1;
    await stub.drawImage(request());
    expect(started).toHaveLength(11);
    expect(imageOutputs(room).at(-1)?.status).toBe('pending');
  });

  test('a workflow that cannot start ends the drawing as failed', async () => {
    const room = new FakeRoom();
    const { stub, request } = await agentWith(room, { failStart: new Error('no workflows') });
    const req = request();
    await stub.drawImage(req);
    const last = imageOutputs(room).at(-1);
    expect(last).toMatchObject({ requestId: req.requestId, status: 'error', reason: 'failed' });
    expect(await rowOf(last?.imageId ?? '')).toMatchObject({ status: 'error', reason: 'failed' });
  });
});

describe('the image workflow reports back', () => {
  test('complete records done and delivers done to the room it was asked from', async () => {
    const room = new FakeRoom();
    const { stub, roomId, userId, request, started } = await agentWith(room);
    const req = request();
    await stub.drawImage(req);
    const { imageId } = started[0] as ImageParams;

    await stub.onWorkflowComplete('IMAGE_WORKFLOW', imageId, {
      status: 'done',
      prompt: '赤い立方体',
      width: 1536,
      height: 1024,
    });
    expect(await rowOf(imageId)).toMatchObject({
      status: 'done',
      prompt: '赤い立方体',
      width: 1536,
      height: 1024,
    });
    expect(room.deliveries.at(-1)).toEqual({
      roomId,
      userId,
      output: { requestId: req.requestId, kind: 'image', status: 'done', imageId, reason: null },
    });
  });

  test('complete with no conversation records and delivers that reason', async () => {
    const room = new FakeRoom();
    const { stub, request, started } = await agentWith(room);
    await stub.drawImage(request());
    const { imageId } = started[0] as ImageParams;
    await stub.onWorkflowComplete('IMAGE_WORKFLOW', imageId, {
      status: 'error',
      reason: 'no-conversation',
      prompt: '',
    });
    expect(await rowOf(imageId)).toMatchObject({ status: 'error', reason: 'no-conversation' });
    expect(imageOutputs(room).at(-1)).toMatchObject({ status: 'error', reason: 'no-conversation' });
  });

  test('error records error reason failed and delivers error', async () => {
    const room = new FakeRoom();
    const { stub, request, started } = await agentWith(room);
    await stub.drawImage(request());
    const { imageId } = started[0] as ImageParams;
    await stub.onWorkflowError('IMAGE_WORKFLOW', imageId, 'model down');
    expect(await rowOf(imageId)).toMatchObject({ status: 'error', reason: 'failed' });
    expect(imageOutputs(room).at(-1)).toMatchObject({ status: 'error', imageId, reason: 'failed' });
  });

  test('a report for a drawing that already ended changes nothing and delivers nothing', async () => {
    const room = new FakeRoom();
    const { stub, request, started } = await agentWith(room);
    await stub.drawImage(request());
    const { imageId } = started[0] as ImageParams;
    await stub.onWorkflowError('IMAGE_WORKFLOW', imageId, 'x');
    const count = room.deliveries.length;
    await stub.onWorkflowComplete('IMAGE_WORKFLOW', imageId, {
      status: 'done',
      prompt: 'p',
      width: 1,
      height: 1,
    });
    expect(room.deliveries).toHaveLength(count);
    expect(await rowOf(imageId)).toMatchObject({ status: 'error' });
  });

  test('a drawing finished after its user left is recorded and delivery failures are ignored', async () => {
    const room = new FakeRoom();
    const { stub, request, started } = await agentWith(room);
    await stub.drawImage(request());
    const { imageId } = started[0] as ImageParams;
    room.failDeliver = new Error('room gone');
    await stub.onWorkflowComplete('IMAGE_WORKFLOW', imageId, {
      status: 'done',
      prompt: 'p',
      width: 1536,
      height: 1024,
    });
    await vi.waitFor(async () => expect(await rowOf(imageId)).toMatchObject({ status: 'done' }));
  });
});

describe('imageForShare', () => {
  test('the owner’s done picture gives its aspect; anything else gives null', async () => {
    const room = new FakeRoom();
    const { stub, userId, request, started } = await agentWith(room);
    await stub.drawImage(request());
    await stub.drawImage(request());
    const [done, pending] = started.map((s) => s.imageId) as [string, string];
    await stub.onWorkflowComplete('IMAGE_WORKFLOW', done, {
      status: 'done',
      prompt: 'p',
      width: 1536,
      height: 1024,
    });

    expect(await stub.imageForShare(userId, done)).toEqual({ aspect: 1.5 });
    expect(await stub.imageForShare('someone-else', done)).toBeNull();
    expect(await stub.imageForShare(userId, pending)).toBeNull();
    expect(await stub.imageForShare(userId, crypto.randomUUID())).toBeNull();
  });
});
