import type { AgentOutput } from '@moxia/protocol';

/** One finished request in `agent_outputs` (ADR 0028). Times are Unix ms. */
export type OutputRow = {
  /** The request id; the key is (userId, id), since the client picks it. */
  id: string;
  userId: string;
  roomId: string;
  kind: AgentOutput['kind'];
  status: Exclude<AgentOutput['status'], 'streaming'>;
  text: string;
  /** The model id that wrote the text, in the catalog's spelling. */
  model: string;
  requestedAt: number;
  completedAt: number;
};

/** What the user's agent produced for them, in `moxia-agent`; only the agent writes it. */
export class OutputStore {
  constructor(private readonly db: D1Database) {}

  async write(row: OutputRow): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO agent_outputs
           (id, user_id, room_id, kind, status, text, model, requested_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        row.id,
        row.userId,
        row.roomId,
        row.kind,
        row.status,
        row.text,
        row.model,
        row.requestedAt,
        row.completedAt,
      )
      .run();
  }
}
