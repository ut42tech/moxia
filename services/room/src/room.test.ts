import { runInDurableObject } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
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

const R1 = crypto.randomUUID();
const R_USER = crypto.randomUUID();

const row = (id: string) =>
  env.DB.prepare('SELECT * FROM rooms WHERE id = ?').bind(id).first<Record<string, unknown>>();

describe('Room records', () => {
  test('create then rename writes the room', async () => {
    const id = crypto.randomUUID();
    const room = exports.Room.getByName(id);
    await room.create({ id, createdBy: 'u1', createdAt: 1 });
    await room.rename(id, '研究室');
    expect(await row(id)).toMatchObject({ title: '研究室', created_by: 'u1' });
  });

  test('a join still succeeds when marking the room active fails', async () => {
    const id = crypto.randomUUID();
    await env.DB.exec('ALTER TABLE rooms RENAME TO rooms_away');
    try {
      await connect(id);
    } finally {
      await env.DB.exec('ALTER TABLE rooms_away RENAME TO rooms');
    }
  });

  test('accepting a WebSocket marks the room active', async () => {
    const id = crypto.randomUUID();
    await exports.Room.getByName(id).create({ id, createdBy: 'u1', createdAt: 1 });
    await connect(id);
    expect((await row(id))?.last_active_at).toBeGreaterThan(1);
  });
});

describe('Room WebSocket', () => {
  test('keeps the user api sent with the socket', async () => {
    await connect(R_USER);
    const room = exports.Room.getByName(R_USER);
    const attachments = await runInDurableObject(room, (_, state) =>
      state.getWebSockets().map((ws) => ws.deserializeAttachment()),
    );
    expect(attachments).toEqual([
      {
        roomId: R_USER,
        userId: 'u1',
        name: '上原拓也',
        connectionId: expect.any(String),
        joined: false,
      },
    ]);
  });

  test('refuses an upgrade without a user with 400', async () => {
    const res = await exports.Room.getByName(R1).fetch('https://room/connect', {
      headers: { Upgrade: 'websocket', 'x-room-id': R1 },
    });
    expect(res.status).toBe(400);
  });

  test('answers hello with welcome and its room id', async () => {
    const ws = await connect(R1);
    const reply = next(ws);
    ws.send('{"type":"hello","protocol":1}');
    expect(JSON.parse((await reply).message ?? '')).toEqual({
      type: 'welcome',
      protocol: 1,
      roomId: R1,
    });
  });

  test.each([['{"type":"hello","protocol":2}'], ['not json']])(
    'closes with 1008 on %j',
    async (data) => {
      const ws = await connect(R1);
      const reply = next(ws);
      ws.send(data);
      expect((await reply).closeCode).toBe(1008);
    },
  );

  test('a request without an upgrade is 426', async () => {
    const res = await exports.Room.getByName(R1).fetch('https://room/connect');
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
    deserializeAttachment: () => ({ roomId: R1 }),
  } as unknown as WebSocket;
  await runInDurableObject(exports.Room.getByName(R1), async (room) => {
    await expect(
      room.webSocketMessage(closing, '{"type":"hello","protocol":1}'),
    ).resolves.toBeUndefined();
  });
  expect(sent).toEqual([]);
});

/** Collects every message a socket receives, parsed. */
function inbox(ws: WebSocket): unknown[] {
  const got: unknown[] = [];
  ws.addEventListener('message', (e) => got.push(JSON.parse(String(e.data))));
  return got;
}

const settle = () => new Promise((r) => setTimeout(r, 50));

type Listed = { type: string; participants?: { connectionId: string; name: string }[] };
const lastList = (got: unknown[]) =>
  (got as Listed[]).filter((m) => m.type === 'participants').at(-1)?.participants ?? [];

describe('participants', () => {
  test('everyone who said hello gets the list of the room', async () => {
    const id = crypto.randomUUID();
    const a = await connect(id);
    const aGot = inbox(a);
    a.send('{"type":"hello","protocol":1}');
    await settle();
    const b = await connect(id);
    const bGot = inbox(b);
    b.send('{"type":"hello","protocol":1}');
    await settle();
    expect((bGot as Listed[]).map((m) => m.type)).toEqual(['welcome', 'participants']);
    expect(lastList(bGot)).toHaveLength(2);
    expect(lastList(aGot)).toHaveLength(2);
    expect(new Set(lastList(aGot).map((p) => p.connectionId)).size).toBe(2);
  });

  test('a second hello is refused with 1008 and broadcasts nothing', async () => {
    const id = crypto.randomUUID();
    const a = await connect(id);
    const aGot = inbox(a);
    a.send('{"type":"hello","protocol":1}');
    const b = await connect(id);
    b.send('{"type":"hello","protocol":1}');
    await settle();
    const before = aGot.length;
    const closed = next(b);
    b.send('{"type":"hello","protocol":1}');
    expect((await closed).closeCode).toBe(1008);
    await settle();
    // a hears only that b left, not another join
    expect(aGot.length).toBe(before + 1);
    expect(lastList(aGot)).toHaveLength(1);
  });

  test('a closed socket leaves the list', async () => {
    const id = crypto.randomUUID();
    const a = await connect(id);
    a.send('{"type":"hello","protocol":1}');
    const b = await connect(id);
    const bGot = inbox(b);
    b.send('{"type":"hello","protocol":1}');
    await settle();
    a.close(1000, 'bye');
    await settle();
    expect(lastList(bGot)).toHaveLength(1);
  });

  test('a socket that never said hello is not listed and gets nothing', async () => {
    const id = crypto.randomUUID();
    const silent = await connect(id);
    const silentGot = inbox(silent);
    const b = await connect(id);
    const bGot = inbox(b);
    b.send('{"type":"hello","protocol":1}');
    await settle();
    expect(lastList(bGot)).toHaveLength(1);
    expect(silentGot).toEqual([]);
  });

  test("another room never gets this room's list", async () => {
    const other = await connect(crypto.randomUUID());
    const otherGot = inbox(other);
    other.send('{"type":"hello","protocol":1}');
    await settle();
    const id = crypto.randomUUID();
    const b = await connect(id);
    b.send('{"type":"hello","protocol":1}');
    await settle();
    expect(lastList(otherGot)).toHaveLength(1);
  });
});
