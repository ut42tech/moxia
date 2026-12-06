/** One share in the room's log (spec 0011). Times are Unix ms; ids are auth user ids. */
export type ShareRow = {
  id: string;
  roomId: string;
  imageId: string;
  sharedBy: string;
  sharedAt: number;
};

/** The room log's shares in `moxia-room` (ADR 0024). Only the Room DO holds one of these. */
export class ShareLog {
  constructor(private readonly db: D1Database) {}

  async shared(row: ShareRow): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO shared_items (id, room_id, kind, image_id, shared_by, shared_at)
         VALUES (?, ?, 'image', ?, ?, ?)`,
      )
      .bind(row.id, row.roomId, row.imageId, row.sharedBy, row.sharedAt)
      .run();
  }

  /** Marks a share deleted; the first delete is the one kept. */
  async deleted(id: string, by: string, at: number): Promise<void> {
    await this.db
      .prepare(
        'UPDATE shared_items SET deleted_by = ?, deleted_at = ? WHERE id = ? AND deleted_at IS NULL',
      )
      .bind(by, at, id)
      .run();
  }
}
