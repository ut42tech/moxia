import type { AgentOutputMessage, SummaryOutput } from '@moxia/protocol';

/**
 * The agent's latest output for this user (spec 0009), without rendering. Only the latest
 * request is kept: `begin` starts one, and outputs for any other request id are ignored.
 * `busy` is true from `begin` until that request is done or failed; after that, nothing more
 * for it is taken, so a late message cannot make it busy again.
 */
export class AgentOutputs {
  private requestId: string | null = null;
  private current: SummaryOutput | null = null;
  private pending = false;

  get latest(): SummaryOutput | null {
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
    if (output.kind !== 'summary' || !this.inFlight(output.requestId)) return;
    this.current = output;
    this.pending = output.status === 'streaming';
  }

  /**
   * Ends `requestId` as failed, keeping its text so far, when no final output came in time.
   * True when it did; false when that request already ended or another one began.
   */
  expire(requestId: string): boolean {
    if (!this.inFlight(requestId)) return false;
    this.current = { requestId, kind: 'summary', status: 'error', text: this.current?.text ?? '' };
    this.pending = false;
    return true;
  }

  private inFlight(requestId: string): boolean {
    return this.pending && requestId === this.requestId;
  }
}
