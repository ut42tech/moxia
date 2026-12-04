import type { AgentRpc, SummaryRequest } from '@moxia/protocol/rpc';

/** An `AgentRpc` that records the requests it gets; `failWith` makes `summarize` reject. */
export class FakeAgent implements AgentRpc {
  readonly summaries: SummaryRequest[] = [];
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
}
