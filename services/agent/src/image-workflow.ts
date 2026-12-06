import { AgentWorkflow, type AgentWorkflowEvent, type AgentWorkflowStep } from 'agents/workflows';
import type { UserAgent } from './user-agent';

/** What the agent starts a drawing with (spec 0011). The Workflow's id is `imageId`. */
export type ImageParams = { imageId: string; userId: string; roomId: string; requestId: string };

/**
 * One drawing (spec 0011, ADR 0013): writes the prompt, draws the picture, stores it at
 * `images/<imageId>`, and reports back to the agent that started it.
 */
export class ImageWorkflow extends AgentWorkflow<UserAgent, ImageParams> {
  async run(_event: AgentWorkflowEvent<ImageParams>, step: AgentWorkflowStep): Promise<void> {
    await step.reportError('not built yet');
  }
}

/** What the Workflow reports to its agent when it ends without an unhandled error. */
export type ImageResult =
  | { status: 'done'; prompt: string; width: number; height: number }
  | { status: 'error'; reason: 'no-conversation'; prompt: '' };
