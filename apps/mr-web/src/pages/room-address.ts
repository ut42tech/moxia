import { isRoomId } from '@moxia/protocol';

/*
 * The room the page is in, kept in the address as `?room=<id>` (spec 0002): a reload opens
 * the same room, and a link can name one. Pure functions over a URL string; main.tsx applies
 * them to `location` and `history`.
 */

const PARAM = 'room';

/** The room id in `url`, or null when there is none or it is not a room id. */
export function roomIdIn(url: string): string | null {
  const value = new URL(url).searchParams.get(PARAM);
  return value !== null && isRoomId(value) ? value : null;
}

/** `url` with `?room=` set to `id`, or removed for null. */
export function withRoomId(url: string, id: string | null): string {
  const next = new URL(url);
  if (id === null) next.searchParams.delete(PARAM);
  else next.searchParams.set(PARAM, id);
  return next.toString();
}
