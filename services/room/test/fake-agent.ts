import type { AgentRpc, ImageRequest, SummaryRequest } from '@moxia/protocol/rpc';

/**
 * An `AgentRpc` that records the requests it gets; `failWith` makes `summarize` and
 * `drawImage` reject. `shareable` maps `userId:imageId` to the aspect `imageForShare` returns.
 */
export class FakeAgent implements AgentRpc {
  readonly summaries: SummaryRequest[] = [];
  readonly drawings: ImageRequest[] = [];
  readonly shareable = new Map<string, number>();
  /** While set, `imageForShare` waits for it before answering. */
  hold: Promise<void> | null = null;
  failWith: Error | null = null;

  async ping(): Promise<'pong'> {
    return 'pong';
  }

  async pingRoom(): Promise<'pong'> {
    return 'pong';
  }

  async summarize(request: SummaryRequest): Promise<void> {
    this.summaries.push(request);
    if (this.failWith !== null) throw this.failWith;
  }

  async drawImage(request: ImageRequest): Promise<void> {
    this.drawings.push(request);
    if (this.failWith !== null) throw this.failWith;
  }

  async imageForShare(userId: string, imageId: string): Promise<{ aspect: number } | null> {
    if (this.hold !== null) await this.hold;
    const aspect = this.shareable.get(`${userId}:${imageId}`);
    return aspect === undefined ? null : { aspect };
  }
}
