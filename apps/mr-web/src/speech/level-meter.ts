/** The quietest level the panel's meter shows; anything below reads as empty. */
const FLOOR_DBFS = -80;

/** How full the panel's level meter is for a level in dBFS, from 0 to 1. */
export function levelFraction(dbfs: number): number {
  if (!Number.isFinite(dbfs)) return 0;
  return Math.min(1, Math.max(0, (dbfs - FLOOR_DBFS) / -FLOOR_DBFS));
}
