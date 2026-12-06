import { PROTOCOL_VERSION } from '@moxia/protocol';
import { exports } from 'cloudflare:workers';
import { expect } from 'vite-plus/test';

export type Got = { type: string; [key: string]: unknown };

export const settle = () => new Promise((r) => setTimeout(r, 50));
export const send = (ws: WebSocket, msg: unknown) => ws.send(JSON.stringify(msg));

/** Opens a socket to room `roomId` as api would hand it over. */
export async function connect(roomId: string, userId: string, name: string): Promise<WebSocket> {
  const res = await exports.Room.getByName(roomId).fetch('https://room/connect', {
    headers: {
      Upgrade: 'websocket',
      'x-room-id': roomId,
      'x-user-id': userId,
      'x-user-name': encodeURIComponent(name),
    },
  });
  expect(res.status).toBe(101);
  const ws = res.webSocket;
  if (!ws) throw new Error('no WebSocket in the response');
  ws.accept();
  return ws;
}

/** Joins `roomId` and returns the socket, everything it receives, and its connection id. */
export async function join(roomId: string, userId: string, name: string) {
  const ws = await connect(roomId, userId, name);
  const got: Got[] = [];
  ws.addEventListener('message', (e) => got.push(JSON.parse(String(e.data)) as Got));
  ws.send(JSON.stringify({ type: 'hello', protocol: PROTOCOL_VERSION }));
  await settle();
  const welcome = got.find((m) => m.type === 'welcome');
  return { ws, got, connectionId: String(welcome?.connectionId) };
}
