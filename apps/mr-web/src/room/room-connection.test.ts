import { expect, test } from 'vite-plus/test';
import type { Participant } from '@moxia/protocol';
import { RoomConnection } from './room-connection';

/** A WebSocket stand-in the test drives. */
class FakeSocket {
  sent: string[] = [];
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
  drop(code = 1006) {
    this.onclose?.({ code } as never);
  }
  receive(msg: object) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
}

const ROOM = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const welcome = { type: 'welcome', protocol: 1, roomId: ROOM };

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
  ws.onopen?.();
  expect(JSON.parse(ws.sent[0])).toEqual({ type: 'hello', protocol: 1 });
  ws.receive(welcome);
  await expect(joined).resolves.toBeUndefined();
});

test('delivers each participants list to its listeners', async () => {
  const { connection, opened } = setup();
  const lists: Participant[][] = [];
  connection.onParticipants((p) => lists.push(p));
  const joined = connection.connect();
  const ws = await opened();
  ws.onopen?.();
  ws.receive(welcome);
  await joined;
  const entry = { connectionId: 'c', userId: 'u', name: 'A' };
  ws.receive({ type: 'participants', participants: [entry] });
  expect(lists).toEqual([[entry]]);
});

test('rejects when the first message is not welcome', async () => {
  const { connection, opened } = setup();
  const joined = connection.connect();
  const ws = await opened();
  ws.onopen?.();
  ws.receive({ type: 'participants', participants: [] });
  await expect(joined).rejects.toThrow();
});

test('close closes the socket', async () => {
  const { connection, opened } = setup();
  const joined = connection.connect();
  const ws = await opened();
  ws.onopen?.();
  ws.receive(welcome);
  await joined;
  connection.close();
  expect(ws.closed).toBe(true);
});

test('rejects when the socket closes before welcome', async () => {
  const { connection, opened } = setup();
  const joined = connection.connect();
  const ws = await opened();
  ws.onopen?.();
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
  ws.onopen?.();
  ws.receive(welcome);
  await joined;
  ws.drop(1006);
  expect(codes).toEqual([1006]);
});
