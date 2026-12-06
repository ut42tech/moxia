import {
  IMAGE_IN_PROGRESS_MS,
  MAX_AGENT_OUTPUT_LENGTH,
  MAX_DRAWINGS_IN_PROGRESS,
  SUMMARY_TIMEOUT_MS,
  type ImageOutput,
  type SummaryOutput,
} from '@moxia/protocol';
import type { AgentRpc, ImageRequest, RoomRpc, SummaryRequest } from '@moxia/protocol/rpc';
import { Agent } from 'agents';
import { streamText, type LanguageModel } from 'ai';
import { DeltaBatcher } from './delta-batcher';
import { ImageStore, type ImageFinish, type ImageRow } from './image-store';
import type { ImageParams, ImageResult } from './image-workflow';
import { MODELS, SUMMARY, thinkingModel } from './models';
import { OutputStore } from './output-store';
import { roomStub } from './stubs';
import { summaryPrompt } from './summary-prompt';

/** The summary when the room has no utterances yet; the model is not called. */
const NOTHING_SAID = 'まだ会話がありません。';

/** One agent per user (ADR 0010), on the Agents SDK. */
export class UserAgent extends Agent<Env> implements AgentRpc {
  /** The room named `roomId`; tests replace it. */
  rooms: (roomId: string) => RoomRpc = (roomId) => roomStub(this.env, roomId);
  /** The model that writes summaries; tests replace it. */
  model: () => LanguageModel = () => thinkingModel(this.env);
  /** The configured id of `model`, in the catalog's spelling, stored with each output. */
  modelId: string = MODELS.think;
  /** A summary that has not finished by then ends as `error`; tests shorten it. */
  summaryTimeoutMs: number = SUMMARY_TIMEOUT_MS;
  /** The clock for drawings; tests replace it to move time. */
  now: () => number = Date.now;
  /** Starts one drawing's Workflow, whose id is the image id (ADR 0013); tests replace it. */
  startWorkflow: (params: ImageParams) => Promise<void> = async (params) => {
    await this.runWorkflow('IMAGE_WORKFLOW', params, { id: params.imageId, agentBinding: 'AGENT' });
  };

  async ping(): Promise<'pong'> {
    return 'pong';
  }

  /** Calls back into a room over the ROOM binding (ADR 0017). */
  async pingRoom(roomName: string): Promise<'pong'> {
    return roomStub(this.env, roomName).pong();
  }

  /**
   * Starts a summary of the room for the user (spec 0009) and returns. The text reaches the
   * user through the room's `deliver`: `streaming` while it grows, then one `done` or `error`.
   */
  async summarize(request: SummaryRequest): Promise<void> {
    this.ctx.waitUntil(this.keptAlive(() => this.runSummary(request, Date.now())));
  }

  /**
   * Starts a drawing for the user (spec 0011) and returns: records it as pending, starts its
   * Workflow and tells the user. Refused (`busy`) while the user has
   * `MAX_DRAWINGS_IN_PROGRESS` drawings in progress; one older than `IMAGE_IN_PROGRESS_MS`
   * no longer counts, in case its Workflow died without reporting.
   */
  async drawImage({ roomId, userId, requestId }: ImageRequest): Promise<void> {
    const store = new ImageStore(this.env.DB);
    const now = this.now();
    const tell = (output: Omit<ImageOutput, 'requestId' | 'kind'>) =>
      this.tell(roomId, userId, { requestId, kind: 'image', ...output });

    const imageId = crypto.randomUUID();
    const started = await store.start(
      { id: imageId, userId, roomId, requestId, model: MODELS.image, requestedAt: now },
      { limit: MAX_DRAWINGS_IN_PROGRESS, since: now - IMAGE_IN_PROGRESS_MS },
    );
    if (!started) {
      await tell({ status: 'error', imageId: null, reason: 'busy' });
      return;
    }
    try {
      await this.startWorkflow({ imageId, userId, roomId, requestId });
    } catch (error) {
      console.error('could not start a drawing', imageId, error);
      await this.endDrawing(imageId, { status: 'error', reason: 'failed', prompt: '' });
      return;
    }
    await tell({ status: 'pending', imageId, reason: null });
  }

  /** The aspect of the user's own finished picture, which they may share; null otherwise. */
  async imageForShare(userId: string, imageId: string): Promise<{ aspect: number } | null> {
    const row = await new ImageStore(this.env.DB).get(imageId);
    if (row === null || row.userId !== userId || row.status !== 'done') return null;
    if (row.width === null || row.height === null) return null;
    return { aspect: row.width / row.height };
  }

  /** The image Workflow ended and reported (ADR 0013). Its id is the image id. */
  override async onWorkflowComplete(
    _workflowName: string,
    workflowId: string,
    result?: unknown,
  ): Promise<void> {
    const ended = result as ImageResult;
    await this.endDrawing(
      workflowId,
      ended.status === 'done'
        ? ended
        : { status: 'error', reason: ended.reason, prompt: ended.prompt },
    );
  }

  /** The image Workflow failed without reporting a result. */
  override async onWorkflowError(
    _workflowName: string,
    workflowId: string,
    error: string,
  ): Promise<void> {
    console.error('a drawing failed', workflowId, error);
    await this.endDrawing(workflowId, { status: 'error', reason: 'failed', prompt: '' });
  }

  /**
   * Records how a pending drawing ended and tells its user in the room it was asked from.
   * A drawing that had already ended is left as it is, and nobody is told again.
   */
  private async endDrawing(
    imageId: string,
    result: DistributiveOmit<ImageFinish, 'completedAt'>,
  ): Promise<void> {
    const store = new ImageStore(this.env.DB);
    const changed = await store.finish(imageId, { ...result, completedAt: this.now() });
    if (!changed) return;
    const row = (await store.get(imageId)) as ImageRow;
    await this.tell(row.roomId, row.userId, {
      requestId: row.requestId,
      kind: 'image',
      status: result.status,
      imageId,
      reason: result.status === 'error' ? result.reason : null,
    });
  }

  /** Hands an output to the user's connections in the room; a room that is gone is fine. */
  private async tell(roomId: string, userId: string, output: ImageOutput): Promise<void> {
    try {
      await this.rooms(roomId).deliver(roomId, userId, output);
    } catch (error) {
      console.error('could not tell the user about a drawing', output.requestId, error);
    }
  }

  /**
   * Runs `work` while the Agents SDK's heartbeat keeps this DO from being evicted as idle.
   * `work` must not throw. If the heartbeat cannot start, the work still runs.
   */
  private async keptAlive(work: () => Promise<void>): Promise<void> {
    let release = () => {};
    try {
      release = await this.keepAlive();
    } catch (error) {
      console.error('keepAlive failed', error);
    }
    try {
      await work();
    } finally {
      release();
    }
  }

  /** Never throws: every path ends with one final delivery, then one row. */
  private async runSummary(request: SummaryRequest, requestedAt: number): Promise<void> {
    const { roomId, userId, requestId } = request;
    const room = this.rooms(roomId);
    const deliver = (status: SummaryOutput['status'], text: string) =>
      room.deliver(roomId, userId, { requestId, kind: 'summary', status, text });
    let text = '';
    let status: 'done' | 'error' = 'done';

    try {
      const model = this.model();
      const lines = await room.transcript(roomId, SUMMARY.transcriptLimit);
      if (lines.length === 0) {
        text = NOTHING_SAID;
      } else {
        const batcher = new DeltaBatcher((t) => deliver('streaming', t), SUMMARY.batchMs);
        try {
          const result = streamText({
            model,
            ...summaryPrompt(lines),
            // A stalled model ends the request instead of leaving it open.
            abortSignal: AbortSignal.timeout(this.summaryTimeoutMs),
          });
          for await (const part of result.fullStream) {
            if (part.type === 'error') throw part.error;
            if (part.type === 'abort') throw new Error('model stream aborted');
            if (part.type !== 'text-delta') continue;
            text = (text + part.text).slice(0, MAX_AGENT_OUTPUT_LENGTH);
            batcher.push(text);
            // The output is capped; reading on would only cost.
            if (text.length >= MAX_AGENT_OUTPUT_LENGTH) break;
          }
        } finally {
          // Nothing `streaming` may follow the final delivery.
          await batcher.flush();
        }
      }
    } catch (error) {
      status = 'error';
      console.error('summary failed', requestId, error);
    }

    try {
      await deliver(status, text);
    } catch (error) {
      console.error('summary delivery failed', requestId, error);
    }

    try {
      await new OutputStore(this.env.DB).write({
        id: requestId,
        userId,
        roomId,
        kind: 'summary',
        status,
        text,
        model: this.modelId,
        requestedAt,
        completedAt: Date.now(),
      });
    } catch (error) {
      console.error('summary row not written', requestId, error);
    }
  }
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
