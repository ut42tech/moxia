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
}
