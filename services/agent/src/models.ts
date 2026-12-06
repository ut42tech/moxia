import { createOpenAI } from '@ai-sdk/openai';
import { createAI } from 'agents/models/ai-sdk';
import type { ImageModel, LanguageModel } from 'ai';

/** How a summary reads the room and streams back (spec 0009). */
export const SUMMARY = {
  /** The latest utterances a summary reads. */
  transcriptLimit: 200,
  /** At most one streaming delivery per this many milliseconds. */
  batchMs: 150,
} as const;

/** How a drawing reads the room and what it asks for (spec 0011). */
export const IMAGE = {
  /** The latest utterances the prompt is written from. */
  transcriptLimit: 200,
  /** Landscape, so a panel sits like a sheet on a board. */
  size: '1536x1024',
  /** Fast and cheap; a drawing is a sketch of an idea. */
  quality: 'low',
  /**
   * The Workflow's steps, each tried twice at most (a retried generation costs again, ADR
   * 0013) and bounded so a drawing ends within IMAGE_IN_PROGRESS_MS (5 min) even in the
   * worst case: 2 × 45 s + 5 s + 2 × 90 s + 5 s = 280 s.
   */
  promptStep: {
    retries: { limit: 1, delay: '5 seconds', backoff: 'constant' },
    timeout: '45 seconds',
  },
  drawStep: {
    retries: { limit: 1, delay: '5 seconds', backoff: 'constant' },
    timeout: '90 seconds',
  },
} as const;

/**
 * Model ids are configuration (ADR 0007, ADR 0020), in the AI Gateway catalog's spelling.
 * `think`: the model that reads the conversation and writes for the user. `image`: the model
 * that draws (spec 0011), in OpenAI's spelling, because it goes to the gateway's
 * provider-native path.
 */
export const MODELS = { think: 'openai/gpt-6.2-sol', image: 'gpt-image-2.6-flare' } as const;

/** The `think` model through the AI binding and the gateway `moxia` (Unified Billing). */
export function thinkingModel(env: Env): LanguageModel {
  return createAI({ binding: env.AI, id: 'moxia' })(MODELS.think);
}

/**
 * The `image` model through the gateway `moxia`'s provider-native OpenAI path (Unified
 * Billing: the gateway supplies the key, so the provider's key is a placeholder).
 */
export function imageModel(env: Env): ImageModel {
  const openai = createOpenAI({ apiKey: 'cloudflare' });
  return createAI({ binding: env.AI, id: 'moxia' }).routed(openai.image(MODELS.image));
}
