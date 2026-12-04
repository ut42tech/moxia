import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ROOM_DATABASE } from '../../services/room/database';
import type { TargetName } from './target';

/** Where `pnpm dev` keeps room's local D1 database (room runs inside api's dev server). */
const D1_DIR = join(
  import.meta.dirname,
  '../../services/api/.cloudflare/state/v3/d1/miniflare-D1DatabaseObject',
);

export type Utterance = { user_id: string; started_at: number; ended_at: number; text: string };

/**
 * The room's utterances in the local dev database (spec 0005). `cf` has no local query
 * command, so the SQLite file is read directly, read-only. Local target only.
 */
export function localUtterances(roomId: string): Utterance[] {
  for (const file of readdirSync(D1_DIR)) {
    if (!file.endsWith('.sqlite') || file === 'metadata.sqlite') continue;
    const db = new DatabaseSync(join(D1_DIR, file), { readOnly: true });
    try {
      const table = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'utterances'").get();
      if (table === undefined) continue;
      return db
        .prepare(
          'SELECT user_id, started_at, ended_at, text FROM utterances WHERE room_id = ? ORDER BY started_at',
        )
        .all(roomId) as Utterance[];
    } finally {
      db.close();
    }
  }
  throw new Error(`no local database with an utterances table in ${D1_DIR}`);
}

const ROOM_DIR = join(import.meta.dirname, '../../services/room');

/**
 * The room's utterances since `since` (ms) in production's database, read with `cf d1 query`
 * from services/room, whose config names the account. Needs the Cloudflare login.
 */
export function productionUtterances(roomId: string, since: number): Utterance[] {
  const out = execFileSync(
    'pnpm',
    [
      'exec',
      'cf',
      'd1',
      'query',
      ROOM_DATABASE.productionId,
      '--sql',
      `SELECT user_id, started_at, ended_at, text FROM utterances WHERE room_id = ? AND started_at >= ${Math.floor(since)} ORDER BY started_at`,
      '--params',
      roomId,
    ],
    { cwd: ROOM_DIR, encoding: 'utf8' },
  );
  const [result] = JSON.parse(out) as [{ results: Utterance[] }];
  return result.results;
}

/** The room's utterances since `since` on `target`. */
export function roomUtterances(target: TargetName, roomId: string, since: number): Utterance[] {
  return target === 'local'
    ? localUtterances(roomId).filter((u) => u.started_at >= since)
    : productionUtterances(roomId, since);
}
