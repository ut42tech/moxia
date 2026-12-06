import { MAX_AGENT_OUTPUT_LENGTH, SUMMARY_TIMEOUT_MS, type SummaryOutput } from '@moxia/protocol';
import type { AgentRpc, ImageRequest, RoomRpc, SummaryRequest } from '@moxia/protocol/rpc';
import { Agent } from 'agents';
import { streamText, type LanguageModel } from 'ai';
import { DeltaBatcher } from './delta-batcher';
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

  /** Drawing (spec 0011): built in its own task; not reachable from clients yet. */
  async drawImage(_request: ImageRequest): Promise<void> {
    throw new Error('drawing is not built yet');
  }

  async imageForShare(_userId: string, _imageId: string): Promise<{ aspect: number } | null> {
    return null;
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
