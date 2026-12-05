/** One final utterance in a room's log (spec 0005). Times are the room's clock, Unix ms. */
export type UtteranceRow = {
  id: string;
  roomId: string;
  userId: string;
  startedAt: number;
  endedAt: number;
  text: string;
};

/** The room's log in `moxia-room` (ADR 0024). Only the Room DO holds one of these. */
export class RoomLog {
  constructor(private readonly db: D1Database) {}

  /** Rejects if the room has no row (foreign key) or the id exists. */
  async add(row: UtteranceRow): Promise<void> {
    await this.db
      .prepare(
        'INSERT INTO utterances (id, room_id, user_id, started_at, ended_at, text) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .bind(row.id, row.roomId, row.userId, row.startedAt, row.endedAt, row.text)
      .run();
  }

  /** The latest `limit` utterances of the room, oldest first. */
  async latest(roomId: string, limit: number): Promise<UtteranceRow[]> {
    const { results } = await this.db
      .prepare(
        'SELECT id, room_id, user_id, started_at, ended_at, text FROM utterances WHERE room_id = ? ORDER BY started_at DESC, id DESC LIMIT ?',
      )
      .bind(roomId, limit)
      .all<{
        id: string;
        room_id: string;
        user_id: string;
        started_at: number;
        ended_at: number;
        text: string;
      }>();
    return results
      .map((r) => ({
        id: r.id,
        roomId: r.room_id,
        userId: r.user_id,
        startedAt: r.started_at,
        endedAt: r.ended_at,
        text: r.text,
      }))
      .reverse();
  }
}
