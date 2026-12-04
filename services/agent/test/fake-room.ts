import type { AgentOutput } from '@moxia/protocol';
import type { NewRoom, RoomRpc, RoomWiring, TranscriptLine } from '@moxia/protocol/rpc';

/** One `deliver` the fake received. */
export type Delivery = { roomId: string; userId: string; output: AgentOutput };

/**
 * A `RoomRpc` with a set transcript that records deliveries. `failTranscript` makes
 * `transcript` reject; `failDeliver` makes every `deliver` reject.
 */
export class FakeRoom implements RoomRpc {
  lines: TranscriptLine[] = [];
  readonly transcriptCalls: { roomId: string; limit: number }[] = [];
  readonly deliveries: Delivery[] = [];
  failTranscript: Error | null = null;
  failDeliver: Error | null = null;

  constructor(lines: TranscriptLine[] = []) {
    this.lines = lines;
  }

  async pong(): Promise<'pong'> {
    return 'pong';
  }

  async create(_room: NewRoom): Promise<void> {}

  async rename(_id: string, _title: string): Promise<void> {}

  async checkWiring(): Promise<RoomWiring> {
    return { room: true, agent: true, roundTrip: true };
  }

  async transcript(roomId: string, limit: number): Promise<TranscriptLine[]> {
    this.transcriptCalls.push({ roomId, limit });
    if (this.failTranscript !== null) throw this.failTranscript;
    return this.lines.slice(-limit);
  }

  async deliver(roomId: string, userId: string, output: AgentOutput): Promise<void> {
    this.deliveries.push({ roomId, userId, output });
    if (this.failDeliver !== null) throw this.failDeliver;
  }

  /** The last delivery's output, if it ended the request. */
  get final(): AgentOutput | undefined {
    const last = this.deliveries.at(-1)?.output;
    return last !== undefined && last.status !== 'streaming' ? last : undefined;
  }
}
