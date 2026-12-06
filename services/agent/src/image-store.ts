/** One drawing in `agent_images` (spec 0011, ADR 0028). Times are Unix ms. */
export type ImageRow = {
  /** The image id; the picture is at `images/<id>` once done. */
  id: string;
  userId: string;
  roomId: string;
  requestId: string;
  status: 'pending' | 'done' | 'error';
  reason: 'no-conversation' | 'failed' | null;
  prompt: string;
  model: string;
  width: number | null;
  height: number | null;
  requestedAt: number;
  completedAt: number | null;
};

export type ImageStart = Pick<
  ImageRow,
  'id' | 'userId' | 'roomId' | 'requestId' | 'model' | 'requestedAt'
>;

export type ImageFinish =
  | { status: 'done'; prompt: string; width: number; height: number; completedAt: number }
  | {
      status: 'error';
      reason: 'no-conversation' | 'failed';
      prompt: string;
      completedAt: number;
    };

type Stored = {
  id: string;
  user_id: string;
  room_id: string;
  request_id: string;
  status: ImageRow['status'];
  reason: ImageRow['reason'];
  prompt: string;
  model: string;
  width: number | null;
  height: number | null;
  requested_at: number;
  completed_at: number | null;
};

/** The users' galleries in `moxia-agent`; only the UserAgent writes them. */
export class ImageStore {
  constructor(private readonly db: D1Database) {}

  /**
   * A drawing that has started; pending until `finish`. With `limit`, it is refused (false)
   * when the user already has `limit` pending drawings requested after `since`. The count
   * and the insert are one statement, so drawings asked for at once cannot pass the limit.
   */
  async start(row: ImageStart, limit?: { limit: number; since: number }): Promise<boolean> {
    const outcome = await this.db
      .prepare(
        `INSERT INTO agent_images (id, user_id, room_id, request_id, status, model, requested_at)
         SELECT ?1, ?2, ?3, ?4, 'pending', ?5, ?6
         WHERE ?7 IS NULL OR (
           SELECT COUNT(*) FROM agent_images
           WHERE user_id = ?2 AND status = 'pending' AND requested_at > ?8
         ) < ?7`,
      )
      .bind(
        row.id,
        row.userId,
        row.roomId,
        row.requestId,
        row.model,
        row.requestedAt,
        limit?.limit ?? null,
        limit?.since ?? 0,
      )
      .run();
    return outcome.meta.changes > 0;
  }

  /** Ends a pending drawing. False when it had already ended (or does not exist). */
  async finish(id: string, result: ImageFinish): Promise<boolean> {
    const done = result.status === 'done';
    const outcome = await this.db
      .prepare(
        `UPDATE agent_images
           SET status = ?, reason = ?, prompt = ?, width = ?, height = ?, completed_at = ?
         WHERE id = ? AND status = 'pending'`,
      )
      .bind(
        result.status,
        done ? null : result.reason,
        result.prompt,
        done ? result.width : null,
        done ? result.height : null,
        result.completedAt,
        id,
      )
      .run();
    return outcome.meta.changes > 0;
  }

  async get(id: string): Promise<ImageRow | null> {
    const row = await this.db
      .prepare('SELECT * FROM agent_images WHERE id = ?')
      .bind(id)
      .first<Stored>();
    if (row === null) return null;
    return {
      id: row.id,
      userId: row.user_id,
      roomId: row.room_id,
      requestId: row.request_id,
      status: row.status,
      reason: row.reason,
      prompt: row.prompt,
      model: row.model,
      width: row.width,
      height: row.height,
      requestedAt: row.requested_at,
      completedAt: row.completed_at,
    };
  }
}
