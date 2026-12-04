import type { Transcriber } from 'agents/voice/types';
import { WorkersAINova3STT } from 'agents/voice/workers-ai';

/**
 * Speech to text (ADR 0026): Deepgram Nova-3 from Deepgram's own streaming API, in Japanese.
 * Service configuration: change the model or its options here only.
 */
export const SPEECH = {
  language: 'ja',
  /** Silence that ends an utterance; the stream feeds 500 ms on speech end. */
  endpointingMs: 300,
} as const;

/** Deepgram's live transcription endpoint; `fetch` opens the WebSocket over https. */
const DEEPGRAM_LISTEN = 'https://api.deepgram.com/v1/listen';
const NOVA_3 = '@cf/deepgram/nova-3';

type AiLike = ConstructorParameters<typeof WorkersAINova3STT>[0];

export function speechTranscriber(apiKey: string): Transcriber {
  return new WorkersAINova3STT(deepgramLive(apiKey), SPEECH);
}

/**
 * The Agents SDK's Nova-3 session, connected to Deepgram's own API instead of Workers AI.
 * The session calls `ai.run('@cf/deepgram/nova-3', params, { websocket: true })` and uses the
 * returned `webSocket`. Workers AI hands those params to Deepgram unchanged, so here they
 * become the query of Deepgram's listen endpoint. `mip_opt_out` keeps the audio out of
 * Deepgram's model improvement program.
 */
export function deepgramLive(apiKey: string, fetcher: typeof fetch = fetch): AiLike {
  return {
    run: async (model, input) => {
      if (model !== NOVA_3) throw new Error(`deepgramLive runs ${NOVA_3}, not ${model}`);
      const url = new URL(DEEPGRAM_LISTEN);
      url.searchParams.set('model', 'nova-3');
      for (const [name, value] of Object.entries(input)) {
        for (const item of Array.isArray(value) ? value : [value]) {
          url.searchParams.append(name, String(item));
        }
      }
      url.searchParams.set('mip_opt_out', 'true');
      const response = await fetcher(url, {
        headers: { Upgrade: 'websocket', Authorization: `Token ${apiKey}` },
      });
      if (response.webSocket === null) await logRefusal(response);
      return response;
    },
  };
}

/**
 * The SDK reports only "did not return a WebSocket" when the upgrade is refused; this logs
 * Deepgram's reason (its `dg-error` header and the body).
 */
async function logRefusal(response: Response): Promise<void> {
  const body = await response
    .clone()
    .text()
    .catch(() => '');
  console.error(
    'speech upgrade refused',
    response.status,
    response.headers.get('dg-error') ?? '',
    body.slice(0, 500),
  );
}
