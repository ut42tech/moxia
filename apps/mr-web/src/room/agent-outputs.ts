import type { AgentOutput, AgentOutputMessage } from '@moxia/protocol';

/**
 * The agent's latest output for this user (spec 0009), without rendering. Only the latest
 * request is kept: `begin` starts one, and outputs for any other request id are ignored.
 * `busy` is true from `begin` until that request is done or failed.
 */
export class AgentOutputs {
  private requestId: string | null = null;
  private current: AgentOutput | null = null;
  private pending = false;

  get latest(): AgentOutput | null {
    return this.current;
  }

  get busy(): boolean {
    return this.pending;
  }

  begin(requestId: string): void {
    this.requestId = requestId;
    this.current = null;
    this.pending = true;
  }

  apply({ type: _type, ...output }: AgentOutputMessage): void {
    if (output.requestId !== this.requestId) return;
    this.current = output;
    this.pending = output.status === 'streaming';
  }
}
