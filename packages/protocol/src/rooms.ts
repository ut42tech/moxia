import { z } from 'zod';

/** A room's id: a lowercase UUID, made by api when the room is created (spec 0002). */
export const roomId = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

export function isRoomId(s: string): boolean {
  return roomId.safeParse(s).success;
}

/**
 * A room's title as a person sets it: trimmed, 1–80 characters (UTF-16 code units, so an
 * emoji counts as 2), one line: no control characters and no line or paragraph separators.
 */
export const roomTitle = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\p{Cc}\u2028\u2029]*$/u);

/** `PATCH /rooms/:roomId`'s body. */
export const renameRoomBody = z.object({ title: roomTitle });

/**
 * A room as api lists it. `title` is null until someone names the room; clients then show
 * its creation date and time. Times are Unix milliseconds.
 */
export type RoomSummary = {
  id: string;
  title: string | null;
  createdAt: number;
  lastActiveAt: number;
};
