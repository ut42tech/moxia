import { expect, test } from 'vite-plus/test';
import type { ClientMessage, HeadMessage, ItemMessage, Participant, Pose } from '@moxia/protocol';
import { RoomLink, type LinkConnection } from './room-link';
import type { SpaceSource } from './shared-space';

/** A connection stand-in: the test plays the room. */
function fakeConnection() {
  const sent: ClientMessage[] = [];
  const listeners = {
    participants: new Set<(p: Participant[]) => void>(),
    head: new Set<(m: HeadMessage) => void>(),
    item: new Set<(m: ItemMessage) => void>(),
  };
  const connection: LinkConnection & {
    sent: ClientMessage[];
    list(p: Participant[]): void;
    head(m: HeadMessage): void;
    item(m: ItemMessage): void;
  } = {
    connectionId: 'self',
    sent,
    send: (msg) => sent.push(msg),
    onParticipants: (l) => (listeners.participants.add(l), () => listeners.participants.delete(l)),
    onHead: (l) => (listeners.head.add(l), () => listeners.head.delete(l)),
    onItem: (l) => (listeners.item.add(l), () => listeners.item.delete(l)),
    list: (p) => listeners.participants.forEach((l) => l(p)),
    head: (m) => listeners.head.forEach((l) => l(m)),
    item: (m) => listeners.item.forEach((l) => l(m)),
  };
  return connection;
}

const person = (connectionId: string, space: string | null = null): Participant => ({
  connectionId,
  userId: connectionId,
  name: connectionId.toUpperCase(),
  space,
});
const pose: Pose = { position: [1, 1.5, -0.5], quaternion: [0, 0, 0, 1] };

function shared(uuid: string): SpaceSource {
  const space = new EventTarget() as SpaceSource;
  space.UUId = uuid;
  return space;
}

test('keeps the latest participants, heads and item, and tells listeners', () => {
  const connection = fakeConnection();
  const link = new RoomLink(connection);
  let changes = 0;
  link.onChange(() => changes++);
  connection.list([person('self'), person('b')]);
  connection.head({ type: 'head', connectionId: 'b', ...pose });
  connection.item({ type: 'item', itemId: 'test-object', ...pose, heldBy: 'b' });
  expect(link.participants?.map((p) => p.name)).toEqual(['SELF', 'B']);
  expect(link.heads.get('b')).toEqual(pose);
  expect(link.item?.heldBy).toBe('b');
  expect(link.nameOf('b')).toBe('B');
  expect(changes).toBe(3);
});

test('a head is dropped when its connection leaves the room', () => {
  const connection = fakeConnection();
  const link = new RoomLink(connection);
  connection.list([person('self'), person('b')]);
  connection.head({ type: 'head', connectionId: 'b', ...pose });
  connection.list([person('self')]);
  expect(link.heads.has('b')).toBe(false);
});

test('a head from someone not (yet) listed is kept until a list without them', () => {
  const connection = fakeConnection();
  const link = new RoomLink(connection);
  connection.head({ type: 'head', connectionId: 'c', ...pose });
  expect(link.heads.has('c')).toBe(true);
});

test('outside a session nothing is shown and there is no alignment', () => {
  const link = new RoomLink(fakeConnection());
  expect(link.alignment).toBeNull();
  expect(link.visible).toBe(false);
});

test('a session without a shared space is local, shown, and reports no space', () => {
  const connection = fakeConnection();
  const link = new RoomLink(connection);
  link.startSession(null);
  expect(link.alignment).toBe('local');
  expect(link.visible).toBe(true);
  expect(connection.sent).toEqual([{ type: 'space', uuid: null }]);
});

test('a shared space is hidden while pending and shown once aligned', () => {
  const connection = fakeConnection();
  const link = new RoomLink(connection);
  connection.list([person('self'), person('b', 'U2')]);
  link.startSession(shared('U1'));
  expect(connection.sent).toEqual([{ type: 'space', uuid: 'U1' }]);
  expect(link.alignment).toBe('pending');
  expect(link.visible).toBe(false);
  connection.list([person('self', 'U1'), person('b', 'U1')]);
  expect(link.alignment).toBe('aligned');
  expect(link.visible).toBe(true);
});

test('ending the session reports no space and hides everything', () => {
  const connection = fakeConnection();
  const link = new RoomLink(connection);
  link.startSession(shared('U1'));
  link.endSession();
  expect(connection.sent.at(-1)).toEqual({ type: 'space', uuid: null });
  expect(link.alignment).toBeNull();
  expect(link.visible).toBe(false);
});

test('the space is reported again once joined, in case the session started first', () => {
  const connection = fakeConnection();
  const link = new RoomLink(connection);
  link.startSession(shared('U1'));
  connection.sent.length = 0;
  link.setHello('welcome from room r1');
  expect(connection.sent).toEqual([{ type: 'space', uuid: 'U1' }]);
});

test('joining outside a session reports nothing', () => {
  const connection = fakeConnection();
  const link = new RoomLink(connection);
  link.setHello('welcome from room r1');
  expect(connection.sent).toEqual([]);
});

test('a head not updated for 2.5 s is stale (its person left mixed reality)', () => {
  const connection = fakeConnection();
  let now = 0;
  const link = new RoomLink(connection, () => now);
  connection.head({ type: 'head', connectionId: 'b', ...pose });
  now = 2499;
  expect(link.freshHeads().has('b')).toBe(true);
  now = 2501;
  expect(link.freshHeads().has('b')).toBe(false);
  connection.head({ type: 'head', connectionId: 'b', ...pose });
  expect(link.freshHeads().get('b')).toEqual(pose);
});

test('between the session start and the shared space answer it is pending and hidden', () => {
  const connection = fakeConnection();
  const link = new RoomLink(connection);
  let changes = 0;
  link.onChange(() => changes++);
  link.beginSession();
  expect(link.alignment).toBe('pending');
  expect(link.visible).toBe(false);
  expect(changes).toBe(1);
  link.startSession(null, 'shared: not granted, NotSupportedError: no');
  expect(link.alignment).toBe('local');
  expect(link.visible).toBe(true);
  expect(link.note).toBe('shared: not granted, NotSupportedError: no');
});

test('a session that ends before the answer leaves mixed reality and clears the note', () => {
  const connection = fakeConnection();
  const link = new RoomLink(connection);
  link.startSession(shared('U1'), 'shared: granted, space ok');
  link.endSession();
  link.beginSession();
  expect(link.note).toBeNull();
  link.endSession();
  expect(link.alignment).toBeNull();
  expect(link.visible).toBe(false);
});
