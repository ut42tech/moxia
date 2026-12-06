import { AgentWorkflow, type AgentWorkflowEvent, type AgentWorkflowStep } from 'agents/workflows';
import type { ImageModel, LanguageModel } from 'ai';
import { drawAndStore, writePrompt } from './image-job';
import { IMAGE, imageModel, thinkingModel } from './models';
import { roomStub } from './stubs';
import type { UserAgent } from './user-agent';

/** What the agent starts a drawing with (spec 0011). The Workflow's id is `imageId`. */
export type ImageParams = { imageId: string; userId: string; roomId: string; requestId: string };

/** What the Workflow reports to its agent when it ends without an unhandled error. */
export type ImageResult =
  | { status: 'done'; prompt: string; width: number; height: number }
  | { status: 'error'; reason: 'no-conversation'; prompt: '' };

/**
 * One drawing (spec 0011, ADR 0013): writes the prompt, draws the picture, stores it at
 * `images/<imageId>`, and reports back to the agent that started it. A failure the steps do
 * not survive reaches the agent's `onWorkflowError`.
 */
export class ImageWorkflow extends AgentWorkflow<UserAgent, ImageParams> {
  /** The model that writes the prompt. */
  protected thinker(): LanguageModel {
    return thinkingModel(this.env);
  }

  /** The model that draws. */
  protected drawer(): ImageModel {
    return imageModel(this.env);
  }

  async run(event: AgentWorkflowEvent<ImageParams>, step: AgentWorkflowStep): Promise<void> {
    const { imageId, roomId } = event.payload;

    // `text` is '' when nobody has spoken yet. (An object, not a bare string: a step's
    // result is stored, and an empty one would read as no result.)
    const { text: prompt } = await step.do('prompt', async () => {
      const lines = await roomStub(this.env, roomId).transcript(roomId, IMAGE.transcriptLimit);
      return { text: lines.length === 0 ? '' : await writePrompt(this.thinker(), lines) };
    });
    if (prompt === '') {
      await step.reportComplete<ImageResult>({
        status: 'error',
        reason: 'no-conversation',
        prompt: '',
      });
      return;
    }

    // A retried generation costs again, so it is tried twice at most (ADR 0013).
    const size = await step.do(
      'generate-and-store',
      { retries: { limit: 1, delay: '5 seconds', backoff: 'constant' } },
      () => drawAndStore(this.drawer(), this.env.IMAGES, imageId, prompt),
    );
    await step.reportComplete<ImageResult>({ status: 'done', prompt, ...size });
  }
}
