import { runInDurableObject } from 'cloudflare:test';
import { exports } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';

async function connect(roomId: string): Promise<WebSocket> {
  const res = await exports.Room.getByName(roomId).fetch('https://room/connect', {
    headers: {
      Upgrade: 'websocket',
      'x-room-id': roomId,
      'x-user-id': 'u1',
      'x-user-name': encodeURIComponent('上原拓也'),
    },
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
  test('keeps the user api sent with the socket', async () => {
    await connect('r-user');
    const room = exports.Room.getByName('r-user');
    const attachments = await runInDurableObject(room, (_, state) =>
      state.getWebSockets().map((ws) => ws.deserializeAttachment()),
    );
    expect(attachments).toEqual([{ roomId: 'r-user', userId: 'u1', name: '上原拓也' }]);
  });

  test('refuses an upgrade without a user with 400', async () => {
    const res = await exports.Room.getByName('r1').fetch('https://room/connect', {
      headers: { Upgrade: 'websocket', 'x-room-id': 'r1' },
    });
    expect(res.status).toBe(400);
  });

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
    const res = await exports.Room.getByName('r1').fetch('https://room/connect');
    expect(res.status).toBe(426);
  });
});

test('a hello queued behind a bad frame is dropped once the socket is closing', async () => {
  // A burst like `bad`, `hello`: the bad frame closes the socket, but the hello is still
  // delivered. Sending on a closing socket throws, so the room must not try.
  const sent: string[] = [];
  const closing = {
    readyState: WebSocket.CLOSING,
    send: (data: string) => {
      sent.push(data);
      throw new TypeError("Can't call WebSocket send() after close()");
    },
    close: () => {},
    deserializeAttachment: () => ({ roomId: 'r1' }),
  } as unknown as WebSocket;
  await runInDurableObject(exports.Room.getByName('r1'), async (room) => {
    await expect(
      room.webSocketMessage(closing, '{"type":"hello","protocol":1}'),
    ).resolves.toBeUndefined();
  });
  expect(sent).toEqual([]);
});
