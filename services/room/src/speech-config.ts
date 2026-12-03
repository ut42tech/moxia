import type { Transcriber } from 'agents/voice/types';
import { WorkersAINova3STT } from 'agents/voice/workers-ai';

/**
 * Speech to text (ADR 0009): Deepgram Nova-3 on Workers AI, in Japanese. Service
 * configuration: change the model or its options here only. No keyterms: Workers AI closes
 * the stream when `keyterm` is passed (checked 2026-12-04), so "moxia" is not boosted.
 */
export const SPEECH = {
  language: 'ja',
  /** Silence that ends an utterance; the stream feeds 500 ms on speech end. */
  endpointingMs: 300,
} as const;

export function speechTranscriber(ai: Ai): Transcriber {
  return new WorkersAINova3STT(ai, SPEECH);
}
