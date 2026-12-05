import { runInDurableObject } from 'cloudflare:test';
import { env, exports } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';
import { FakeAgent } from '../test/fake-agent';
import { FakeTranscriber } from '../test/fake-transcriber';
import type { Room } from './room';

async function connect(roomId: string, userId = 'u1', name = '上原拓也'): Promise<WebSocket> {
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
        space: null,
        mic: false,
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
    ws.send('{"type":"hello","protocol":4}');
    expect(JSON.parse((await reply).message ?? '')).toEqual({
      type: 'welcome',
      protocol: 4,
      roomId: R1,
      connectionId: expect.any(String),
    });
  });

  test.each([['{"type":"hello","protocol":1}'], ['not json']])(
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
      room.webSocketMessage(closing, '{"type":"hello","protocol":4}'),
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

type Listed = {
  type: string;
  participants?: { connectionId: string; name: string; space: string | null }[];
};
const lastList = (got: unknown[]) =>
  (got as Listed[]).filter((m) => m.type === 'participants').at(-1)?.participants ?? [];

describe('participants', () => {
  test('everyone who said hello gets the list of the room', async () => {
    const id = crypto.randomUUID();
    const a = await connect(id);
    const aGot = inbox(a);
    a.send('{"type":"hello","protocol":4}');
    await settle();
    const b = await connect(id);
    const bGot = inbox(b);
    b.send('{"type":"hello","protocol":4}');
    await settle();
    expect((bGot as Listed[]).map((m) => m.type)).toEqual(['welcome', 'participants', 'item']);
    expect(lastList(bGot)).toHaveLength(2);
    expect(lastList(aGot)).toHaveLength(2);
    expect(new Set(lastList(aGot).map((p) => p.connectionId)).size).toBe(2);
  });

  test('a second hello is refused with 1008 and broadcasts nothing', async () => {
    const id = crypto.randomUUID();
    const a = await connect(id);
    const aGot = inbox(a);
    a.send('{"type":"hello","protocol":4}');
    const b = await connect(id);
    b.send('{"type":"hello","protocol":4}');
    await settle();
    const before = aGot.length;
    const closed = next(b);
    b.send('{"type":"hello","protocol":4}');
    expect((await closed).closeCode).toBe(1008);
    await settle();
    // a hears only that b left, not another join
    expect(aGot.length).toBe(before + 1);
    expect(lastList(aGot)).toHaveLength(1);
  });

  test('a closed socket leaves the list', async () => {
    const id = crypto.randomUUID();
    const a = await connect(id);
    a.send('{"type":"hello","protocol":4}');
    const b = await connect(id);
    const bGot = inbox(b);
    b.send('{"type":"hello","protocol":4}');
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
    b.send('{"type":"hello","protocol":4}');
    await settle();
    expect(lastList(bGot)).toHaveLength(1);
    expect(silentGot).toEqual([]);
  });

  test("another room never gets this room's list", async () => {
    const other = await connect(crypto.randomUUID());
    const otherGot = inbox(other);
    other.send('{"type":"hello","protocol":4}');
    await settle();
    const id = crypto.randomUUID();
    const b = await connect(id);
    b.send('{"type":"hello","protocol":4}');
    await settle();
    expect(lastList(otherGot)).toHaveLength(1);
  });
});

type Got = { type: string; [key: string]: unknown };

/** Joins `id` and returns the socket, everything it receives, and its connection id. */
async function join(id: string, userId = 'u1', name = '上原拓也') {
  const ws = await connect(id, userId, name);
  const got = inbox(ws) as Got[];
  ws.send('{"type":"hello","protocol":4}');
  await settle();
  const welcome = got.find((m) => m.type === 'welcome');
  return { ws, got, connectionId: String(welcome?.connectionId) };
}

const send = (ws: WebSocket, msg: unknown) => ws.send(JSON.stringify(msg));
const pose = { position: [1, 1.5, -0.5], quaternion: [0, 0, 0, 1] };

describe('shared space', () => {
  test('welcome carries the connection id the participants list uses', async () => {
    const a = await join(crypto.randomUUID());
    expect(lastList(a.got).map((p) => p.connectionId)).toEqual([a.connectionId]);
  });

  test('a reported space is listed for everyone', async () => {
    const id = crypto.randomUUID();
    const a = await join(id);
    const b = await join(id);
    send(a.ws, { type: 'space', uuid: 'U1' });
    await settle();
    for (const got of [a.got, b.got]) {
      const spaces = Object.fromEntries(lastList(got).map((p) => [p.connectionId, p.space]));
      expect(spaces).toEqual({ [a.connectionId]: 'U1', [b.connectionId]: null });
    }
  });

  test('a head reaches the others with its connection id, and not the sender', async () => {
    const id = crypto.randomUUID();
    const a = await join(id);
    const b = await join(id);
    send(a.ws, { type: 'head', ...pose });
    await settle();
    expect(b.got.filter((m) => m.type === 'head')).toEqual([
      { type: 'head', connectionId: a.connectionId, ...pose },
    ]);
    expect(a.got.filter((m) => m.type === 'head')).toEqual([]);
  });

  test('a head before hello closes the socket with 1008', async () => {
    const ws = await connect(crypto.randomUUID());
    const reply = next(ws);
    send(ws, { type: 'head', ...pose });
    expect((await reply).closeCode).toBe(1008);
  });

  test('a head with a bad coordinate closes the socket and reaches nobody', async () => {
    const id = crypto.randomUUID();
    const a = await join(id);
    const b = await join(id);
    const closed = next(a.ws);
    send(a.ws, { type: 'head', position: [0, null, 0], quaternion: [0, 0, 0, 1] });
    expect((await closed).closeCode).toBe(1008);
    await settle();
    expect(b.got.filter((m) => m.type === 'head')).toEqual([]);
  });
});

const item = (got: Got[]) => got.filter((m) => m.type === 'item').at(-1);
const start = {
  type: 'item',
  itemId: 'test-object',
  position: [0, 1, -1],
  quaternion: [0, 0, 0, 1],
  heldBy: null,
};
const moved = { position: [0.3, 1.2, -0.8], quaternion: [0, 0.7071, 0, 0.7071] };

describe('the test object', () => {
  test('a client gets it at the start pose right after joining', async () => {
    const a = await join(crypto.randomUUID());
    expect(a.got.map((m) => m.type)).toEqual(['welcome', 'participants', 'item']);
    expect(item(a.got)).toEqual(start);
  });

  test('one holder at a time: a second grab only tells the asker who holds it', async () => {
    const id = crypto.randomUUID();
    const a = await join(id);
    const b = await join(id);
    send(a.ws, { type: 'grab', itemId: 'test-object' });
    await settle();
    expect(item(a.got)).toMatchObject({ heldBy: a.connectionId });
    expect(item(b.got)).toMatchObject({ heldBy: a.connectionId });
    const aCount = a.got.length;
    send(b.ws, { type: 'grab', itemId: 'test-object' });
    await settle();
    expect(item(b.got)).toMatchObject({ heldBy: a.connectionId });
    expect(a.got.length).toBe(aCount);
  });

  test('grabs sent at the same moment give exactly one holder', async () => {
    const id = crypto.randomUUID();
    const a = await join(id);
    const b = await join(id);
    send(a.ws, { type: 'grab', itemId: 'test-object' });
    send(b.ws, { type: 'grab', itemId: 'test-object' });
    await settle();
    const holder = item(a.got)?.heldBy;
    expect([a.connectionId, b.connectionId]).toContain(holder);
    expect(item(b.got)?.heldBy).toBe(holder);
  });

  test('only the holder moves and releases it', async () => {
    const id = crypto.randomUUID();
    const a = await join(id);
    const b = await join(id);
    send(a.ws, { type: 'grab', itemId: 'test-object' });
    await settle();
    const before = b.got.length;
    send(b.ws, { type: 'move', itemId: 'test-object', ...moved });
    send(b.ws, { type: 'release', itemId: 'test-object', ...moved });
    await settle();
    expect(b.got.length).toBe(before);
    send(a.ws, { type: 'move', itemId: 'test-object', ...moved });
    await settle();
    expect(item(b.got)).toEqual({ ...start, ...moved, heldBy: a.connectionId });
    send(a.ws, { type: 'release', itemId: 'test-object', ...moved });
    await settle();
    expect(item(b.got)).toEqual({ ...start, ...moved, heldBy: null });
    expect(item(a.got)).toEqual({ ...start, ...moved, heldBy: null });
  });

  test('a holder that disconnects lets go where it was', async () => {
    const id = crypto.randomUUID();
    const a = await join(id);
    const b = await join(id);
    send(a.ws, { type: 'grab', itemId: 'test-object' });
    send(a.ws, { type: 'move', itemId: 'test-object', ...moved });
    await settle();
    a.ws.close(1000, 'bye');
    await settle();
    expect(item(b.got)).toEqual({ ...start, ...moved, heldBy: null });
  });

  test('is kept in storage, so it survives the room hibernating', async () => {
    const id = crypto.randomUUID();
    const a = await join(id);
    send(a.ws, { type: 'grab', itemId: 'test-object' });
    send(a.ws, { type: 'release', itemId: 'test-object', ...moved });
    await settle();
    const stored = await runInDurableObject(exports.Room.getByName(id), (_, state) =>
      state.storage.get('test-object'),
    );
    expect(stored).toEqual({ itemId: 'test-object', ...moved, heldBy: null });
  });

  test('is back at the start when the room empties and someone joins again', async () => {
    const id = crypto.randomUUID();
    const a = await join(id);
    send(a.ws, { type: 'grab', itemId: 'test-object' });
    send(a.ws, { type: 'release', itemId: 'test-object', ...moved });
    await settle();
    a.ws.close(1000, 'bye');
    await settle();
    const b = await join(id);
    expect(item(b.got)).toEqual(start);
  });
});

/** A created room whose transcriber is a fake, joined by two sockets; `a` has its mic on. */
async function speechRoom() {
  const id = crypto.randomUUID();
  const stub = exports.Room.getByName(id);
  await stub.create({ id, createdBy: 'u1', createdAt: 1 });
  const fake = new FakeTranscriber();
  await runInDurableObject(stub, (room) => {
    room.transcriber = fake;
  });
  const a = await join(id);
  const b = await join(id);
  send(a.ws, { type: 'mic', on: true });
  await settle();
  return { id, stub, fake, a, b };
}

/** Runs a fake transcriber callback inside the room, as the real session's events are. */
const inRoom = (stub: DurableObjectStub<Room>, fn: () => void) => runInDurableObject(stub, fn);

const audio = (bytes = 3200) => new Uint8Array(bytes).fill(1).buffer;
const captions = (got: Got[]) => got.filter((m) => m.type === 'caption');
const utterances = (roomId: string) =>
  env.DB.prepare('SELECT * FROM utterances WHERE room_id = ?')
    .bind(roomId)
    .all<Record<string, unknown>>()
    .then((r) => r.results);

describe('speech (spec 0005)', () => {
  test('audio before hello closes the socket with 1008', async () => {
    const ws = await connect(crypto.randomUUID());
    const reply = next(ws);
    ws.send(audio());
    expect((await reply).closeCode).toBe(1008);
  });

  test('audio while the microphone is off closes the socket with 1008', async () => {
    const { b } = await speechRoom();
    const reply = next(b.ws);
    b.ws.send(audio());
    expect((await reply).closeCode).toBe(1008);
  });

  test('a frame longer than 200 ms closes the socket with 1008', async () => {
    const { a } = await speechRoom();
    const reply = next(a.ws);
    a.ws.send(audio(6401));
    expect((await reply).closeCode).toBe(1008);
  });

  test('audio reaches the transcriber', async () => {
    const { a, fake } = await speechRoom();
    a.ws.send(audio());
    await settle();
    expect(fake.fedBytes()).toBe(3200);
  });

  test("interim results reach everyone as captions with the speaker's connection", async () => {
    const { a, b, fake, stub } = await speechRoom();
    a.ws.send(audio());
    await settle();
    await inRoom(stub, () => fake.last.onInterim?.('こんにちは'));
    await settle();
    for (const got of [a.got, b.got]) {
      expect(captions(got)).toEqual([
        {
          type: 'caption',
          connectionId: a.connectionId,
          utteranceId: expect.any(String),
          text: 'こんにちは',
          final: false,
        },
      ]);
    }
  });

  test('speech end feeds silence, and the utterance is captioned and written once', async () => {
    const { id, a, b, fake, stub } = await speechRoom();
    a.ws.send(audio());
    await settle();
    send(a.ws, { type: 'speech-end' });
    await settle();
    expect(fake.fedBytes()).toBeGreaterThan(3200);
    await inRoom(stub, () => fake.last.onUtterance?.('こんにちは'));
    await settle();
    expect(captions(b.got).at(-1)).toMatchObject({ text: 'こんにちは', final: true });
    const rows = await utterances(id);
    expect(rows).toEqual([expect.objectContaining({ user_id: 'u1', text: 'こんにちは' })]);
    expect(Number(rows[0]?.started_at)).toBeLessThanOrEqual(Number(rows[0]?.ended_at));
  });

  test('a room that lost its streams opens a new one on the next frame', async () => {
    const { a, stub, fake } = await speechRoom();
    a.ws.send(audio());
    await settle();
    await runInDurableObject(stub, (room) => room['streams'].clear());
    a.ws.send(audio());
    await settle();
    expect(fake.sessions).toHaveLength(2);
    expect(a.ws.readyState).toBe(WebSocket.OPEN);
  });

  test.each([
    ['leaves', (ws: WebSocket) => ws.close(1000, 'bye')],
    ['turns the microphone off', (ws: WebSocket) => send(ws, { type: 'mic', on: false })],
  ])('a speaker who %s mid-utterance still gets it written once', async (_, stop) => {
    const { id, a, fake, stub } = await speechRoom();
    a.ws.send(audio());
    await settle();
    await inRoom(stub, () => fake.last.onInterim?.('さようなら'));
    stop(a.ws);
    await settle();
    await inRoom(stub, () => fake.last.onUtterance?.('さようなら'));
    await settle();
    expect((await utterances(id)).map((r) => r.text)).toEqual(['さようなら']);
    expect(fake.last.closed).toBe(true);
  });

  test('a transcriber that cannot open leaves heads and the object working', async () => {
    const { a, b, stub } = await speechRoom();
    let opened = 0;
    await runInDurableObject(stub, (room) => {
      room.transcriber = {
        createSession: (options) => {
          opened++;
          queueMicrotask(() => options?.onFatalError?.(new Error('quota')));
          return { feed: () => {}, close: () => {} };
        },
      };
    });
    a.ws.send(audio());
    await settle();
    a.ws.send(audio());
    await settle();
    expect(opened).toBe(1);
    send(a.ws, { type: 'head', ...pose });
    send(a.ws, { type: 'grab', itemId: 'test-object' });
    await settle();
    expect(b.got.filter((m) => m.type === 'head')).toHaveLength(1);
    expect(item(b.got)).toMatchObject({ heldBy: a.connectionId });
  });
});

/** A created room whose agents are one fake; u1 has two sockets and u2 has one. */
async function agentRoom() {
  const id = crypto.randomUUID();
  const stub = exports.Room.getByName(id);
  await stub.create({ id, createdBy: 'u1', createdAt: 1 });
  const agent = new FakeAgent();
  const asked: string[] = [];
  const clock = { now: 1_000_000 };
  await runInDurableObject(stub, (room) => {
    room.agents = (userId) => {
      asked.push(userId);
      return agent;
    };
    room.now = () => clock.now;
  });
  const a1 = await join(id, 'u1', '上原');
  const a2 = await join(id, 'u1', '上原');
  const b = await join(id, 'u2', '瀬戸崎');
  return { id, stub, agent, asked, clock, a1, a2, b };
}

const R1_ID = crypto.randomUUID();
const R2_ID = crypto.randomUUID();
const outputs = (got: Got[]) => got.filter((m) => m.type === 'agent-output');
const output = (text: string, status: 'streaming' | 'done' | 'error' = 'streaming') => ({
  requestId: R1_ID,
  kind: 'summary' as const,
  status,
  text,
});

describe('agent summary (spec 0009)', () => {
  test('hello stores the speaker name, and the transcript names who said what', async () => {
    const { id, stub } = await agentRoom();
    await env.DB.batch(
      [
        ['x1', 'u1', 1000, 'こんにちは'],
        ['x2', 'u2', 2000, 'どうも'],
        ['x3', 'u3', 3000, 'ひとこと'],
      ].map(([uid, user, at, text]) =>
        env.DB.prepare(
          'INSERT INTO utterances (id, room_id, user_id, started_at, ended_at, text) VALUES (?, ?, ?, ?, ?, ?)',
        ).bind(`${id}${uid}`, id, user, at, Number(at) + 1, text),
      ),
    );
    expect(await stub.transcript(id, 50)).toEqual([
      { speaker: '上原', startedAt: 1000, text: 'こんにちは' },
      { speaker: '瀬戸崎', startedAt: 2000, text: 'どうも' },
      { speaker: '参加者', startedAt: 3000, text: 'ひとこと' },
    ]);
    expect(await stub.transcript(id, 1)).toEqual([
      { speaker: '参加者', startedAt: 3000, text: 'ひとこと' },
    ]);
  });

  test("a summary request calls that user's agent with the room and request ids", async () => {
    const { id, agent, asked, a1 } = await agentRoom();
    send(a1.ws, { type: 'summary-request', requestId: R1_ID });
    await settle();
    expect(asked).toEqual(['u1']);
    expect(agent.summaries).toEqual([{ roomId: id, userId: 'u1', requestId: R1_ID }]);
  });

  test('a second request from the same user before done is refused, told only to the asker', async () => {
    const { agent, a1, a2, b } = await agentRoom();
    send(a1.ws, { type: 'summary-request', requestId: R1_ID });
    await settle();
    send(a2.ws, { type: 'summary-request', requestId: R2_ID });
    await settle();
    expect(agent.summaries.map((s) => s.requestId)).toEqual([R1_ID]);
    expect(outputs(a2.got)).toEqual([
      { type: 'agent-output', requestId: R2_ID, kind: 'summary', status: 'error', text: '' },
    ]);
    expect(outputs(a1.got)).toEqual([]);
    expect(outputs(b.got)).toEqual([]);
  });

  test('after done a new request goes through', async () => {
    const { stub, id, agent, a1 } = await agentRoom();
    send(a1.ws, { type: 'summary-request', requestId: R1_ID });
    await settle();
    await stub.deliver(id, 'u1', output('x', 'done'));
    send(a1.ws, { type: 'summary-request', requestId: R2_ID });
    await settle();
    expect(agent.summaries.map((s) => s.requestId)).toEqual([R1_ID, R2_ID]);
  });

  test('done clears the mark even when the user has no open socket', async () => {
    const { stub, id, agent, a1, a2 } = await agentRoom();
    send(a1.ws, { type: 'summary-request', requestId: R1_ID });
    await settle();
    a1.ws.close(1000, 'bye');
    a2.ws.close(1000, 'bye');
    await settle();
    await expect(stub.deliver(id, 'u1', output('x', 'done'))).resolves.toBeUndefined();
    const again = await join(id, 'u1', '上原');
    send(again.ws, { type: 'summary-request', requestId: R2_ID });
    await settle();
    expect(agent.summaries.map((s) => s.requestId)).toEqual([R1_ID, R2_ID]);
  });

  test("deliver reaches both of the user's sockets and not another user's", async () => {
    const { stub, id, a1, a2, b } = await agentRoom();
    await stub.deliver(id, 'u1', output('まとめ'));
    await settle();
    const expected = [{ type: 'agent-output', ...output('まとめ') }];
    expect(outputs(a1.got)).toEqual(expected);
    expect(outputs(a2.got)).toEqual(expected);
    expect(outputs(b.got)).toEqual([]);
  });

  test('deliver to a user with no socket resolves without error', async () => {
    const { stub, id } = await agentRoom();
    await expect(stub.deliver(id, 'nobody', output('x'))).resolves.toBeUndefined();
  });

  test('a failing summarize sends that user an error and clears the mark', async () => {
    const { agent, a1, a2, b } = await agentRoom();
    agent.failWith = new Error('agent down');
    send(a1.ws, { type: 'summary-request', requestId: R1_ID });
    await settle();
    const error = {
      type: 'agent-output',
      requestId: R1_ID,
      kind: 'summary',
      status: 'error',
      text: '',
    };
    expect(outputs(a1.got)).toEqual([error]);
    expect(outputs(a2.got)).toEqual([error]);
    expect(outputs(b.got)).toEqual([]);
    agent.failWith = null;
    send(a1.ws, { type: 'summary-request', requestId: R2_ID });
    await settle();
    expect(agent.summaries.map((s) => s.requestId)).toEqual([R1_ID, R2_ID]);
  });

  test('a summary request before hello closes the socket with 1008', async () => {
    const ws = await connect(crypto.randomUUID());
    const reply = next(ws);
    send(ws, { type: 'summary-request', requestId: R1_ID });
    expect((await reply).closeCode).toBe(1008);
  });

  test('a request older than 120 s with no delivery is replaced by a new one', async () => {
    const { agent, clock, a1 } = await agentRoom();
    send(a1.ws, { type: 'summary-request', requestId: R1_ID });
    await settle();
    clock.now += 119_000;
    send(a1.ws, { type: 'summary-request', requestId: R2_ID });
    await settle();
    expect(agent.summaries).toHaveLength(1);
    clock.now += 2_000;
    send(a1.ws, { type: 'summary-request', requestId: R2_ID });
    await settle();
    expect(agent.summaries.map((s) => s.requestId)).toEqual([R1_ID, R2_ID]);
  });

  test("a done for an older request does not clear a newer request's mark", async () => {
    const { stub, id, agent, clock, a1 } = await agentRoom();
    const R3_ID = crypto.randomUUID();
    send(a1.ws, { type: 'summary-request', requestId: R1_ID });
    await settle();
    clock.now += 121_000;
    send(a1.ws, { type: 'summary-request', requestId: R2_ID });
    await settle();
    await stub.deliver(id, 'u1', output('late', 'done')); // for R1_ID
    send(a1.ws, { type: 'summary-request', requestId: R3_ID });
    await settle();
    expect(agent.summaries.map((s) => s.requestId)).toEqual([R1_ID, R2_ID]);
    expect(outputs(a1.got).map((m) => [m.requestId, m.status])).toEqual([
      [R1_ID, 'done'],
      [R3_ID, 'error'],
    ]);
  });
});
