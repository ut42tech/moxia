import type { NewRoom } from '@moxia/protocol/rpc';

/** The room's row in `moxia-room` (ADR 0024). Only the Room DO holds one of these. */
export class RoomRecord {
  constructor(private readonly db: D1Database) {}

  /** Rejects if the id exists (primary key), leaving that room unchanged. */
  async create(room: NewRoom): Promise<void> {
    await this.db
      .prepare(
        'INSERT INTO rooms (id, title, created_by, created_at, last_active_at) VALUES (?, NULL, ?, ?, ?)',
      )
      .bind(room.id, room.createdBy, room.createdAt, room.createdAt)
      .run();
  }

  async rename(id: string, title: string): Promise<void> {
    await this.db.prepare('UPDATE rooms SET title = ? WHERE id = ?').bind(title, id).run();
  }

  /** Marks the room active at `at` (Unix ms); the room list is ordered by it. */
  async touch(id: string, at: number): Promise<void> {
    await this.db.prepare('UPDATE rooms SET last_active_at = ? WHERE id = ?').bind(at, id).run();
  }
}
