import {
  GALLERY_PAGE_SIZE,
  IMAGE_IN_PROGRESS_MS,
  type GalleryImage,
  type GalleryPage,
} from '@moxia/protocol';
import { Hono } from 'hono';
import { requireUser, type SignedIn } from './session';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type DrawingRow = {
  id: string;
  user_id: string;
  room_id: string;
  status: GalleryImage['status'];
  reason: GalleryImage['reason'];
  prompt: string;
  width: number | null;
  height: number | null;
  requested_at: number;
};

/**
 * Pictures and galleries (spec 0011, ADR 0028). api only reads: agent's `agent_images`,
 * room's `shared_items` and `rooms`, and the files in R2. Who may read a picture follows
 * from its references: its owner, and anyone signed in once it was shared into a room.
 */
export const images = new Hono<SignedIn>()
  /** A picture's bytes. Unknown, malformed and forbidden ids are all 404. */
  .get('/images/:imageId', requireUser, async (c) => {
    const imageId = c.req.param('imageId');
    if (!UUID.test(imageId) || !(await mayRead(c.env, c.get('user').id, imageId))) {
      return c.text('not found', 404);
    }
    const file = await c.env.IMAGES.get(`images/${imageId}`);
    if (file === null) return c.text('not found', 404);
    return new Response(file.body, {
      headers: {
        'Content-Type': file.httpMetadata?.contentType ?? 'application/octet-stream',
        // Pictures never change; only this browser may keep one.
        'Cache-Control': 'private, max-age=31536000, immutable',
      },
    });
  })
  /** The signed-in user's gallery, newest first; `before` (Unix ms) pages on. */
  .get('/me/images', requireUser, async (c) => {
    const before = Number(c.req.query('before') ?? Number.MAX_SAFE_INTEGER);
    if (!Number.isFinite(before)) return c.text('invalid before', 400);
    const { results } = await c.env.AGENT_DB.prepare(
      `SELECT id, user_id, room_id, status, reason, prompt, width, height, requested_at
       FROM agent_images WHERE user_id = ? AND requested_at < ?
       ORDER BY requested_at DESC, id DESC LIMIT ?`,
    )
      .bind(c.get('user').id, before, GALLERY_PAGE_SIZE + 1)
      .all<DrawingRow>();
    const rows = results.slice(0, GALLERY_PAGE_SIZE);
    const titles = await roomTitles(
      c.env.ROOM_DB,
      rows.map((r) => r.room_id),
    );
    const stale = Date.now() - IMAGE_IN_PROGRESS_MS;
    const page: GalleryPage = {
      images: rows.map((row) => toGalleryImage(row, titles.get(row.room_id) ?? null, stale)),
      next: results.length > GALLERY_PAGE_SIZE ? (rows.at(-1)?.requested_at ?? null) : null,
    };
    return c.json(page);
  });

/** The owner may read a picture; anyone may once it has been shared into a room. */
async function mayRead(env: Env, userId: string, imageId: string): Promise<boolean> {
  const own = await env.AGENT_DB.prepare(
    "SELECT 1 FROM agent_images WHERE id = ? AND user_id = ? AND status = 'done'",
  )
    .bind(imageId, userId)
    .first();
  if (own !== null) return true;
  const shared = await env.ROOM_DB.prepare('SELECT 1 FROM shared_items WHERE image_id = ? LIMIT 1')
    .bind(imageId)
    .first();
  return shared !== null;
}

async function roomTitles(db: D1Database, ids: string[]): Promise<Map<string, string | null>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const { results } = await db
    .prepare(`SELECT id, title FROM rooms WHERE id IN (${unique.map(() => '?').join(',')})`)
    .bind(...unique)
    .all<{ id: string; title: string | null }>();
  return new Map(results.map((r) => [r.id, r.title]));
}

/** A pending drawing requested before `stale` died without reporting: it lists as failed. */
function toGalleryImage(row: DrawingRow, roomTitle: string | null, stale: number): GalleryImage {
  const dead = row.status === 'pending' && row.requested_at <= stale;
  return {
    id: row.id,
    roomId: row.room_id,
    roomTitle,
    status: dead ? 'error' : row.status,
    reason: dead ? 'failed' : row.reason,
    prompt: row.prompt,
    aspect: row.width !== null && row.height !== null ? row.width / row.height : null,
    requestedAt: row.requested_at,
  };
}
