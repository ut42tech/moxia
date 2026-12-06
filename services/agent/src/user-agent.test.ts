import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import type { SummaryOutput } from '@moxia/protocol';
import { MockLanguageModelV4 } from 'ai/test';
import { runInDurableObject } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { describe, expect, test, vi } from 'vite-plus/test';
import { FakeRoom } from '../test/fake-room';

test('ping answers pong', async () => {
  expect(await exports.UserAgent.getByName('a1').ping()).toBe('pong');
});

const LINES = [
  { speaker: '上原', startedAt: 1000, text: '発表の順番を決めよう' },
  { speaker: '瀬戸崎', startedAt: 2000, text: 'デモを先にしましょう' },
];

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

/**
 * A mock model that streams `deltas`, then waits for `release()` before it finishes (or,
 * with `failWith`, fails instead of finishing).
 */
function mockModel(deltas: string[], failWith?: Error) {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const model = new MockLanguageModelV4({
    modelId: 'mock-think',
    doStream: async () => ({
      stream: new ReadableStream<LanguageModelV4StreamPart>({
        async start(controller) {
          controller.enqueue({ type: 'stream-start', warnings: [] });
          controller.enqueue({ type: 'text-start', id: 't' });
          for (const delta of deltas) controller.enqueue({ type: 'text-delta', id: 't', delta });
          await gate;
          if (failWith !== undefined) {
            controller.error(failWith);
            return;
          }
          controller.enqueue({ type: 'text-end', id: 't' });
          controller.enqueue({
            type: 'finish',
            usage,
            finishReason: { unified: 'stop', raw: 'stop' },
          });
          controller.close();
        },
      }),
    }),
  });
  return { model, release };
}

/** A user's agent wired to `room` and `model`; returns the stub and a fresh request. */
async function agentWith(room: FakeRoom, model: MockLanguageModelV4, timeoutMs?: number) {
  const userId = crypto.randomUUID();
  const stub = exports.UserAgent.getByName(userId);
  await runInDurableObject(stub, (agent) => {
    agent.rooms = () => room;
    agent.model = () => model;
    agent.modelId = 'test/think';
    if (timeoutMs !== undefined) agent.summaryTimeoutMs = timeoutMs;
  });
  const request = { roomId: crypto.randomUUID(), userId, requestId: crypto.randomUUID() };
  return { stub, request };
}

const row = (id: string) =>
  env.DB.prepare('SELECT * FROM agent_outputs WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();

/** Waits until the request has its final delivery and its row. */
async function finished(room: FakeRoom, id: string) {
  await vi.waitFor(
    async () => {
      expect(room.final).toBeDefined();
      expect(await row(id)).not.toBeNull();
    },
    { timeout: 5000 },
  );
}

describe('summarize (spec 0009)', () => {
  test('returns before the stream ends, then streams and ends with done', async () => {
    const room = new FakeRoom(LINES);
    const { model, release } = mockModel(['いまの', '話題']);
    const { stub, request } = await agentWith(room, model);

    await stub.summarize(request);
    expect(room.final).toBeUndefined();
    release();
    await finished(room, request.requestId);

    expect(room.transcriptCalls).toEqual([{ roomId: request.roomId, limit: 200 }]);
    const outputs = room.deliveries.map((d) => d.output) as SummaryOutput[];
    expect(outputs.at(-1)).toEqual({
      requestId: request.requestId,
      kind: 'summary',
      status: 'done',
      text: 'いまの話題',
    });
    const streaming = outputs.slice(0, -1);
    expect(streaming.length).toBeGreaterThan(0);
    expect(streaming.every((o) => o.status === 'streaming')).toBe(true);
    expect(streaming.at(-1)?.text).toBe('いまの話題');
    expect(
      room.deliveries.every((d) => d.roomId === request.roomId && d.userId === request.userId),
    ).toBe(true);
    expect(JSON.stringify(model.doStreamCalls[0]?.prompt)).toContain('上原: 発表の順番を決めよう');

    expect(await row(request.requestId)).toMatchObject({
      user_id: request.userId,
      room_id: request.roomId,
      kind: 'summary',
      status: 'done',
      text: 'いまの話題',
      model: 'test/think',
    });
  });

  test('an empty transcript ends with a note and does not call the model', async () => {
    const room = new FakeRoom([]);
    const { model } = mockModel(['unused']);
    const { stub, request } = await agentWith(room, model);

    await stub.summarize(request);
    await finished(room, request.requestId);

    expect(model.doStreamCalls).toHaveLength(0);
    expect(room.deliveries.map((d) => d.output)).toEqual([
      {
        requestId: request.requestId,
        kind: 'summary',
        status: 'done',
        text: 'まだ会話がありません。',
      },
    ]);
    expect(await row(request.requestId)).toMatchObject({
      status: 'done',
      text: 'まだ会話がありません。',
    });
  });

  test('a model that fails after one chunk ends with error and the text so far', async () => {
    const room = new FakeRoom(LINES);
    const { model, release } = mockModel(['いまの'], new Error('model down'));
    const { stub, request } = await agentWith(room, model);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      await stub.summarize(request);
      release();
      await finished(room, request.requestId);
    } finally {
      logged.mockRestore();
    }

    expect(room.final).toEqual({
      requestId: request.requestId,
      kind: 'summary',
      status: 'error',
      text: 'いまの',
    });
    expect(room.deliveries.filter((d) => d.output.status !== 'streaming')).toHaveLength(1);
    expect(await row(request.requestId)).toMatchObject({ status: 'error', text: 'いまの' });
  });

  test('a transcript that cannot be read ends with error', async () => {
    const room = new FakeRoom(LINES);
    room.failTranscript = new Error('room gone');
    const { model } = mockModel(['unused']);
    const { stub, request } = await agentWith(room, model);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      await stub.summarize(request);
      await finished(room, request.requestId);
    } finally {
      logged.mockRestore();
    }

    expect(model.doStreamCalls).toHaveLength(0);
    expect(room.final).toMatchObject({ status: 'error', text: '' });
    expect(await row(request.requestId)).toMatchObject({ status: 'error' });
  });

  test('a row that cannot be written still ends with done', async () => {
    const room = new FakeRoom(LINES);
    const { model, release } = mockModel(['いまの', '話題']);
    const { stub, request } = await agentWith(room, model);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    await env.DB.exec('ALTER TABLE agent_outputs RENAME TO agent_outputs_away');
    try {
      await stub.summarize(request);
      release();
      await vi.waitFor(() => expect(logged).toHaveBeenCalled(), { timeout: 5000 });
    } finally {
      await env.DB.exec('ALTER TABLE agent_outputs_away RENAME TO agent_outputs');
      logged.mockRestore();
    }

    expect(room.final).toMatchObject({ status: 'done', text: 'いまの話題' });
  });

  test('a model that stalls ends with error and the text so far when time runs out', async () => {
    const room = new FakeRoom(LINES);
    const { model } = mockModel(['いまの']);
    const { stub, request } = await agentWith(room, model, 100);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      await stub.summarize(request);
      await finished(room, request.requestId);
    } finally {
      logged.mockRestore();
    }

    expect(room.final).toEqual({
      requestId: request.requestId,
      kind: 'summary',
      status: 'error',
      text: 'いまの',
    });
    expect(room.deliveries.filter((d) => d.output.status !== 'streaming')).toHaveLength(1);
    expect(await row(request.requestId)).toMatchObject({ status: 'error', text: 'いまの' });
  });
});
