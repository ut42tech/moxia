/**
 * A one-minute ticket to join a room (ADR 0012). Browsers cannot set headers on a
 * WebSocket, so the bearer token goes to api over HTTPS and only the ticket goes in the
 * WebSocket's URL.
 */
export async function fetchRoomTicket(
  api: string,
  token: string,
  roomId: string,
  fetchFn: typeof fetch = fetch,
): Promise<string> {
  const res = await fetchFn(`${api}/rooms/${encodeURIComponent(roomId)}/ticket`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    credentials: 'omit',
  });
  if (!res.ok) throw new Error(`ticket refused: ${res.status}`);
  const { ticket } = (await res.json()) as { ticket: string };
  return ticket;
}
