import { APICallError, type LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { MockImageModelV4, MockLanguageModelV4 } from 'ai/test';
import { env } from 'cloudflare:workers';
import { expect, test } from 'vite-plus/test';
import { drawAndStore, writePrompt } from './image-job';
import { IMAGE } from './models';

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

function textModel(text: string) {
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: 'text', text }],
      finishReason: { unified: 'stop', raw: 'stop' },
      usage,
      warnings: [],
    }),
  });
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

test('writePrompt returns the model’s paragraph, trimmed', async () => {
  const prompt = await writePrompt(textModel('  森の中の教室で学ぶ子どもたち \n'), [
    { speaker: '上原', startedAt: 1, text: '森の中に教室がある' },
  ]);
  expect(prompt).toBe('森の中の教室で学ぶ子どもたち');
});

test('drawAndStore writes images/<id> once and returns the size it asked for', async () => {
  const calls: unknown[] = [];
  const model = new MockImageModelV4({
    doGenerate: async (options) => {
      calls.push(options);
      return {
        images: [PNG],
        warnings: [],
        response: { timestamp: new Date(), modelId: 'm', headers: {} },
      };
    },
  });
  const imageId = crypto.randomUUID();
  const size = await drawAndStore(model, env.IMAGES, imageId, '森の中の教室');

  expect(size).toEqual({ width: 1536, height: 1024 });
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ prompt: '森の中の教室', size: IMAGE.size, n: 1 });
  const stored = await env.IMAGES.get(`images/${imageId}`);
  expect(stored?.httpMetadata?.contentType).toBe('image/png');
  expect(new Uint8Array((await stored?.arrayBuffer()) ?? new ArrayBuffer(0))).toEqual(PNG);
});

test('drawAndStore asks the model once; the Workflow step owns the retries (ADR 0013)', async () => {
  let calls = 0;
  const model = new MockImageModelV4({
    doGenerate: async () => {
      calls++;
      throw new APICallError({
        message: 'overloaded',
        url: 'https://api.openai.com/v1/images/generations',
        requestBodyValues: {},
        statusCode: 529,
        isRetryable: true,
      });
    },
  });
  await expect(drawAndStore(model, env.IMAGES, crypto.randomUUID(), 'x')).rejects.toThrow();
  expect(calls).toBe(1);
});
