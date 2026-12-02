import type { RoomSummary } from '@moxia/protocol';

/** Every room, newest activity first (spec 0002). Throws with the status when refused. */
export async function fetchRooms(
  api: string,
  token: string,
  fetchFn: typeof fetch = fetch,
): Promise<RoomSummary[]> {
  const res = await fetchFn(`${api}/rooms`, {
    headers: { Authorization: `Bearer ${token}` },
    credentials: 'omit',
  });
  if (!res.ok) throw new Error(`room list refused: ${res.status}`);
  const { rooms } = (await res.json()) as { rooms: RoomSummary[] };
  return rooms;
}
