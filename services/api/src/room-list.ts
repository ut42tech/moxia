import type { RoomSummary } from '@moxia/protocol';

/*
 * Reads room's database (ADR 0024). SELECT only: every write goes through the Room DO.
 */

type RoomRow = { id: string; title: string | null; created_at: number; last_active_at: number };

const COLUMNS = 'id, title, created_at, last_active_at';

function summary(row: RoomRow): RoomSummary {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    lastActiveAt: row.last_active_at,
  };
}

/** Every room, newest activity first (spec 0002). */
export async function listRooms(db: D1Database): Promise<RoomSummary[]> {
  const { results } = await db
    .prepare(`SELECT ${COLUMNS} FROM rooms ORDER BY last_active_at DESC, created_at DESC, id`)
    .all<RoomRow>();
  return results.map(summary);
}

export async function findRoom(db: D1Database, id: string): Promise<RoomSummary | null> {
  const row = await db
    .prepare(`SELECT ${COLUMNS} FROM rooms WHERE id = ?`)
    .bind(id)
    .first<RoomRow>();
  return row === null ? null : summary(row);
}
