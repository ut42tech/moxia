import type { AgentRpc, SummaryRequest } from '@moxia/protocol/rpc';
import { Agent } from 'agents';
import { roomStub } from './stubs';

/** One agent per user (ADR 0010), on the Agents SDK. For now it only answers wiring checks. */
export class UserAgent extends Agent<Env> implements AgentRpc {
  async ping(): Promise<'pong'> {
    return 'pong';
  }

  /** Calls back into a room over the ROOM binding (ADR 0017). */
  async pingRoom(roomName: string): Promise<'pong'> {
    return roomStub(this.env, roomName).pong();
  }

  async summarize(_request: SummaryRequest): Promise<void> {
    throw new Error('not implemented');
  }
}
