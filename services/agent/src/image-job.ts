import type { TranscriptLine } from '@moxia/protocol/rpc';
import { generateImage, generateText, type ImageModel, type LanguageModel } from 'ai';
import { imagePrompt } from './image-prompt';
import { IMAGE } from './models';

/** The image prompt the `think` model writes from the conversation (spec 0011). */
export async function writePrompt(model: LanguageModel, lines: TranscriptLine[]): Promise<string> {
  const { text } = await generateText({ model, ...imagePrompt(lines) });
  return text.trim();
}

/**
 * Draws `prompt` and writes the picture once to `images/<imageId>` (ADR 0028). Returns the
 * size it asked for; the bytes never leave this function.
 */
export async function drawAndStore(
  model: ImageModel,
  bucket: R2Bucket,
  imageId: string,
  prompt: string,
): Promise<{ width: number; height: number }> {
  const { image } = await generateImage({
    model,
    prompt,
    n: 1,
    size: IMAGE.size,
    // The Workflow step retries (ADR 0013); a retry here would pay again within one try.
    maxRetries: 0,
    providerOptions: { openai: { quality: IMAGE.quality } },
  });
  await bucket.put(`images/${imageId}`, image.uint8Array, {
    httpMetadata: { contentType: image.mediaType },
  });
  const [width, height] = IMAGE.size.split('x').map(Number) as [number, number];
  return { width, height };
}
