import { expect, test } from 'vite-plus/test';
import { PROTOCOL_VERSION, type Participant } from '@moxia/protocol';
import { RoomConnection } from './room-connection';

/** A WebSocket stand-in the test drives. */
class FakeSocket {
  sent: string[] = [];
  /** WebSocket's readyState: 0 connecting, 1 open, 3 closed. */
  readyState = 0;
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  constructor(readonly url: string) {}
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  drop(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code } as never);
  }
  receive(msg: object) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
}

const ROOM = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const welcome = { type: 'welcome', protocol: PROTOCOL_VERSION, roomId: ROOM, connectionId: 'c1' };

function setup() {
  let socket: FakeSocket | undefined;
  const connection = new RoomConnection({
    api: 'https://api.test',
    token: 't',
    roomId: ROOM,
    fetchFn: async () => Response.json({ ticket: 'tk' }),
    socket: (url) => {
      socket = new FakeSocket(url);
      return socket as unknown as WebSocket;
    },
  });
  const opened = async () => {
    for (let i = 0; i < 10 && socket === undefined; i++) await Promise.resolve();
    if (!socket) throw new Error('no socket');
    return socket;
  };
  return { connection, opened };
}

test('joins with a ticket, says hello and resolves on welcome', async () => {
  const { connection, opened } = setup();
  const joined = connection.connect();
  const ws = await opened();
  expect(ws.url).toBe(`wss://api.test/rooms/${ROOM}/connect?ticket=tk`);
  ws.open();
  expect(JSON.parse(ws.sent[0])).toEqual({ type: 'hello', protocol: PROTOCOL_VERSION });
  ws.receive(welcome);
  await expect(joined).resolves.toBeUndefined();
});

test('delivers each participants list to its listeners', async () => {
  const { connection, opened } = setup();
  const lists: Participant[][] = [];
  connection.onParticipants((p) => lists.push(p));
  const joined = connection.connect();
  const ws = await opened();
  ws.open();
  ws.receive(welcome);
  await joined;
  const entry = { connectionId: 'c', userId: 'u', name: 'A', space: null };
  ws.receive({ type: 'participants', participants: [entry] });
  expect(lists).toEqual([[entry]]);
});

test('rejects when the first message is not welcome', async () => {
  const { connection, opened } = setup();
  const joined = connection.connect();
  const ws = await opened();
  ws.open();
  ws.receive({ type: 'participants', participants: [] });
  await expect(joined).rejects.toThrow();
});

test('close closes the socket', async () => {
  const { connection, opened } = setup();
  const joined = connection.connect();
  const ws = await opened();
  ws.open();
  ws.receive(welcome);
  await joined;
  connection.close();
  expect(ws.closed).toBe(true);
});

test('rejects when the socket closes before welcome', async () => {
  const { connection, opened } = setup();
  const joined = connection.connect();
  const ws = await opened();
  ws.open();
  ws.drop(1008);
  await expect(joined).rejects.toThrow(/1008/);
});

test('rejects on a socket error before welcome', async () => {
  const { connection, opened } = setup();
  const joined = connection.connect();
  const ws = await opened();
  ws.onerror?.();
  await expect(joined).rejects.toThrow();
});

test('tells its listeners when the connection drops after welcome', async () => {
  const { connection, opened } = setup();
  const codes: number[] = [];
  connection.onClosed((code) => codes.push(code));
  const joined = connection.connect();
  const ws = await opened();
  ws.open();
  ws.receive(welcome);
  await joined;
  ws.drop(1006);
  expect(codes).toEqual([1006]);
});

async function joined() {
  const { connection, opened } = setup();
  const done = connection.connect();
  const ws = await opened();
  ws.open();
  ws.receive(welcome);
  await done;
  return { connection, ws };
}

const pose = { position: [1, 1.5, -0.5], quaternion: [0, 0, 0, 1] } as {
  position: [number, number, number];
  quaternion: [number, number, number, number];
};

test('knows its connection id from welcome', async () => {
  const { connection } = await joined();
  expect(connection.connectionId).toBe('c1');
});

test('sends a message once open, and drops it before', async () => {
  const { connection, opened } = setup();
  expect(() => connection.send({ type: 'head', ...pose })).not.toThrow();
  const done = connection.connect();
  const ws = await opened();
  connection.send({ type: 'space', uuid: null });
  expect(ws.sent).toEqual([]);
  ws.open();
  ws.receive(welcome);
  await done;
  connection.send({ type: 'head', ...pose });
  expect(JSON.parse(ws.sent.at(-1) ?? '')).toEqual({ type: 'head', ...pose });
  ws.drop();
  const count = ws.sent.length;
  connection.send({ type: 'head', ...pose });
  expect(ws.sent.length).toBe(count);
});

test('delivers heads and items to their listeners until unsubscribed', async () => {
  const { connection, ws } = await joined();
  const heads: unknown[] = [];
  const items: unknown[] = [];
  const stopHeads = connection.onHead((m) => heads.push(m));
  connection.onItem((m) => items.push(m));
  const head = { type: 'head', connectionId: 'c2', ...pose };
  const item = {
    type: 'item',
    itemId: 'test-object',
    ...pose,
    heldBy: null,
    content: { kind: 'cube' },
  };
  ws.receive(head);
  ws.receive(item);
  stopHeads();
  ws.receive(head);
  expect(heads).toEqual([head]);
  expect(items).toEqual([item]);
});

test('sends audio as a binary frame once open, and drops it otherwise', async () => {
  const { connection, opened } = setup();
  const pcm = new ArrayBuffer(3200);
  connection.sendAudio(pcm);
  const joined = connection.connect();
  const ws = await opened();
  ws.open();
  ws.receive(welcome);
  await joined;
  connection.sendAudio(pcm);
  expect(ws.sent.filter((d) => (d as unknown) instanceof ArrayBuffer)).toEqual([pcm]);
});

test('delivers captions to their listeners', async () => {
  const { connection, opened } = setup();
  const joined = connection.connect();
  const ws = await opened();
  ws.open();
  ws.receive(welcome);
  await joined;
  const got: unknown[] = [];
  connection.onCaption((m) => got.push(m));
  const caption = {
    type: 'caption',
    connectionId: 'c2',
    utteranceId: 'u1',
    text: 'こんにちは',
    final: false,
  };
  ws.receive(caption);
  expect(got).toEqual([caption]);
});

test('delivers agent outputs to their listeners', async () => {
  const { connection, opened } = setup();
  const joined = connection.connect();
  const ws = await opened();
  ws.open();
  ws.receive(welcome);
  await joined;
  const got: unknown[] = [];
  connection.onAgentOutput((m) => got.push(m));
  const output = {
    type: 'agent-output',
    requestId: crypto.randomUUID(),
    kind: 'summary',
    status: 'streaming',
    text: 'So far',
  };
  ws.receive(output);
  expect(got).toEqual([output]);
});

test('delivers item removals to their listeners', async () => {
  const { connection, opened } = setup();
  const joined = connection.connect();
  const ws = await opened();
  ws.open();
  ws.receive(welcome);
  await joined;
  const got: unknown[] = [];
  connection.onItemRemoved((m) => got.push(m));
  const removed = { type: 'item-removed', itemId: crypto.randomUUID(), by: '瀬戸崎' };
  ws.receive(removed);
  expect(got).toEqual([removed]);
});
