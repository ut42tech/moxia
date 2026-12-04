import { describe, expect, test } from 'vite-plus/test';
import { SPEECH, speechTranscriber, throughGateway } from './speech-config';

type Call = { model: string; input: unknown; options: unknown };

function recordingAi(calls: Call[]): Ai {
  return {
    run: (model: string, input: unknown, options: unknown) => {
      calls.push({ model, input, options });
      return new Promise(() => {});
    },
  } as unknown as Ai;
}

describe('throughGateway', () => {
  test('adds the gateway and keeps the caller’s options', async () => {
    const calls: Call[] = [];
    void throughGateway(recordingAi(calls), 'g').run('@cf/x', { a: 1 }, { websocket: true });
    expect(calls).toEqual([
      { model: '@cf/x', input: { a: 1 }, options: { websocket: true, gateway: { id: 'g' } } },
    ]);
  });
});

describe('speechTranscriber', () => {
  test('opens Nova-3 streams through the configured gateway', async () => {
    const calls: Call[] = [];
    const session = speechTranscriber(recordingAi(calls)).createSession({});
    await Promise.resolve();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.model).toBe('@cf/deepgram/nova-3');
    expect(calls[0]?.options).toEqual({ websocket: true, gateway: { id: SPEECH.gateway } });
    session.close();
  });
});
