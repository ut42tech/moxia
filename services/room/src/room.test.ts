import { env } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';

async function connect(roomId: string): Promise<WebSocket> {
  const res = await env.ROOM.getByName(roomId).fetch('https://room/connect', {
    headers: { Upgrade: 'websocket', 'x-room-id': roomId },
  });
  expect(res.status).toBe(101);
  const ws = res.webSocket;
  if (!ws) throw new Error('no WebSocket in the response');
  ws.accept();
  return ws;
}

function next(ws: WebSocket): Promise<{ message?: string; closeCode?: number }> {
  return new Promise((resolve) => {
    ws.addEventListener('message', (e) => resolve({ message: String(e.data) }), { once: true });
    ws.addEventListener('close', (e) => resolve({ closeCode: e.code }), { once: true });
  });
}

describe('Room WebSocket', () => {
  test('answers hello with welcome and its room id', async () => {
    const ws = await connect('r1');
    const reply = next(ws);
    ws.send('{"type":"hello","protocol":1}');
    expect(JSON.parse((await reply).message ?? '')).toEqual({
      type: 'welcome',
      protocol: 1,
      roomId: 'r1',
    });
  });

  test.each([['{"type":"hello","protocol":2}'], ['not json']])(
    'closes with 1008 on %j',
    async (data) => {
      const ws = await connect('r1');
      const reply = next(ws);
      ws.send(data);
      expect((await reply).closeCode).toBe(1008);
    },
  );

  test('a request without an upgrade is 426', async () => {
    const res = await env.ROOM.getByName('r1').fetch('https://room/connect');
    expect(res.status).toBe(426);
  });
});
