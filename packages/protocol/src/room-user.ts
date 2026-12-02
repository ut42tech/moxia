import type { SessionUser } from './rpc';

/** The part of `Headers` used here; this package does not depend on a runtime's types. */
export interface HeaderBag {
  get(name: string): string | null;
  set(name: string, value: string): void;
}

/** Who is joining a room, as api hands it to the Room DO with the WebSocket upgrade. */
export type RoomUser = { roomId: string; userId: string; name: string };

/**
 * Sets the room and the ticket's user on the upgrade api forwards (ADR 0012), replacing any
 * the client sent. The name is URI-encoded: header values must be ByteStrings.
 */
export function setRoomUser(headers: HeaderBag, roomId: string, user: SessionUser): void {
  headers.set('x-room-id', roomId);
  headers.set('x-user-id', user.id);
  headers.set('x-user-name', encodeURIComponent(user.name));
}

/** The user `setRoomUser` set, or null when a header is missing or malformed. */
export function readRoomUser(headers: HeaderBag): RoomUser | null {
  const roomId = headers.get('x-room-id');
  const userId = headers.get('x-user-id');
  const name = headers.get('x-user-name');
  if (!roomId || !userId || name === null) return null;
  try {
    return { roomId, userId, name: decodeURIComponent(name) };
  } catch {
    return null;
  }
}
