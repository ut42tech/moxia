import type { Transcriber } from 'agents/voice/types';
import { WorkersAINova3STT } from 'agents/voice/workers-ai';

/**
 * Speech to text (ADR 0009): Deepgram Nova-3 on Workers AI, in Japanese, with product terms
 * as keyterms. Service configuration: change the model or its options here only.
 */
export const SPEECH = {
  language: 'ja',
  keyterms: ['moxia', 'AI'],
  /** Silence that ends an utterance; the stream feeds 500 ms on speech end. */
  endpointingMs: 300,
} as const;

export function speechTranscriber(ai: Ai): Transcriber {
  return new WorkersAINova3STT(ai, { ...SPEECH, keyterms: [...SPEECH.keyterms] });
}
