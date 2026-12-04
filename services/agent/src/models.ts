import { createAI } from 'agents/models/ai-sdk';
import type { LanguageModel } from 'ai';

/** How a summary reads the room and streams back (spec 0009). */
export const SUMMARY = {
  /** The latest utterances a summary reads. */
  transcriptLimit: 200,
  /** At most one streaming delivery per this many milliseconds. */
  batchMs: 150,
  /** A summary still streaming after this many milliseconds ends as `error`. */
  timeoutMs: 90_000,
} as const;

/**
 * Model ids are configuration (ADR 0007, ADR 0020), in the AI Gateway catalog's spelling.
 * `think`: the model that reads the conversation and writes for the user.
 */
export const MODELS = { think: 'openai/gpt-6.2-sol' } as const;

/** The `think` model through the AI binding and the gateway `moxia` (Unified Billing). */
export function thinkingModel(env: Env): LanguageModel {
  return createAI({ binding: env.AI, id: 'moxia' })(MODELS.think);
}
