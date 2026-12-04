import type { Transcriber } from 'agents/voice/types';
import { WorkersAINova3STT } from 'agents/voice/workers-ai';

/**
 * Speech to text (ADR 0009): Deepgram Nova-3 on Workers AI, in Japanese, through AI
 * Gateway. Service configuration: change the model or its options here only. No keyterms:
 * Workers AI closes the stream when `keyterm` is passed (checked 2026-12-04), so "Moxia" is
 * not boosted.
 */
export const SPEECH = {
  /**
   * The AI Gateway the streams go through (ADR 0007). The gateway bills Workers AI to the
   * account's prepaid credits, so speech keeps working past the daily free allocation.
   */
  gateway: 'moxia',
  language: 'ja',
  /** Silence that ends an utterance; the stream feeds 500 ms on speech end. */
  endpointingMs: 300,
} as const;

type AiLike = ConstructorParameters<typeof WorkersAINova3STT>[0];

export function speechTranscriber(ai: Ai): Transcriber {
  const { gateway, ...options } = SPEECH;
  return new WorkersAINova3STT(throughGateway(ai, gateway), options);
}

/**
 * The binding with every call routed through the gateway. The SDK's session calls
 * `ai.run(model, input, { websocket: true })` and takes no gateway option, so it is added
 * here.
 */
export function throughGateway(ai: Ai, id: string): AiLike {
  return {
    run: async (model, input, options) => {
      const result = await (ai.run as AiLike['run'])(model, input, {
        ...options,
        gateway: { id },
      });
      if (options?.websocket === true) await logRefusal(model, result);
      return result;
    },
  };
}

/**
 * The SDK reports only "did not return a WebSocket" when the upgrade is refused; this logs
 * what came back instead, so the reason (a limit, the gateway) can be read in the logs.
 */
async function logRefusal(model: string, result: unknown): Promise<void> {
  if (!(result instanceof Response)) {
    if ((result as { webSocket?: unknown } | null)?.webSocket == null) {
      console.error('speech upgrade refused', model, JSON.stringify(result)?.slice(0, 500));
    }
    return;
  }
  if (result.webSocket !== null) return;
  const body = await result
    .clone()
    .text()
    .catch(() => '');
  console.error('speech upgrade refused', model, result.status, body.slice(0, 500));
}
