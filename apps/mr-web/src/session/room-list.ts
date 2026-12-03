import type { RoomSummary } from '@moxia/protocol';

/*
 * The room list on api (spec 0002). Bearer token, no cookies; a refusal throws with its
 * status and never the token.
 */

async function call<T>(
  fetchFn: typeof fetch,
  what: string,
  url: string,
  token: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await fetchFn(url, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${token}` },
    credentials: 'omit',
  });
  if (!res.ok) throw new Error(`${what} refused: ${res.status}`);
  return (await res.json()) as T;
}

/** Every room, newest activity first. */
export async function fetchRooms(
  api: string,
  token: string,
  fetchFn: typeof fetch = fetch,
): Promise<RoomSummary[]> {
  const { rooms } = await call<{ rooms: RoomSummary[] }>(
    fetchFn,
    'room list',
    `${api}/rooms`,
    token,
  );
  return rooms;
}

/** One room, or null when api has no such room. */
export async function fetchRoom(
  api: string,
  token: string,
  id: string,
  fetchFn: typeof fetch = fetch,
): Promise<RoomSummary | null> {
  const res = await fetchFn(`${api}/rooms/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${token}` },
    credentials: 'omit',
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`room refused: ${res.status}`);
  return ((await res.json()) as { room: RoomSummary }).room;
}

/** A new, untitled room. */
export async function createRoom(
  api: string,
  token: string,
  fetchFn: typeof fetch = fetch,
): Promise<RoomSummary> {
  const { room } = await call<{ room: RoomSummary }>(
    fetchFn,
    'room create',
    `${api}/rooms`,
    token,
    {
      method: 'POST',
    },
  );
  return room;
}

/** Renames a room; api checks the title with the same rule (`roomTitle`). */
export async function renameRoom(
  api: string,
  token: string,
  id: string,
  title: string,
  fetchFn: typeof fetch = fetch,
): Promise<RoomSummary> {
  const { room } = await call<{ room: RoomSummary }>(
    fetchFn,
    'room rename',
    `${api}/rooms/${encodeURIComponent(id)}`,
    token,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    },
  );
  return room;
}
