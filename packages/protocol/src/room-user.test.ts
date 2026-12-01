import { expect, test } from 'vite-plus/test';
import { readRoomUser, setRoomUser, type HeaderBag } from './room-user';

/** A Map-backed HeaderBag; header names are lower-case here. */
function headersOf(init: Record<string, string> = {}): HeaderBag {
  const map = new Map(Object.entries(init));
  return { get: (name) => map.get(name) ?? null, set: (name, value) => void map.set(name, value) };
}

const user = { id: 'u1', name: '上原拓也' };

test('a Japanese name survives the headers api sends to a room', () => {
  const headers = headersOf();
  setRoomUser(headers, 'r1', user);
  expect(readRoomUser(headers)).toEqual({ roomId: 'r1', userId: 'u1', name: '上原拓也' });
});

test('replaces a user the client sent itself', () => {
  const headers = headersOf({ 'x-user-id': 'attacker', 'x-user-name': 'attacker' });
  setRoomUser(headers, 'r1', user);
  expect(readRoomUser(headers)).toMatchObject({ userId: 'u1', name: '上原拓也' });
});

test.each([
  ['no user', headersOf({ 'x-room-id': 'r1', 'x-user-name': 'n' })],
  ['no room', headersOf({ 'x-user-id': 'u1', 'x-user-name': 'n' })],
  [
    'a name that is not URI-encoded',
    headersOf({ 'x-room-id': 'r1', 'x-user-id': 'u1', 'x-user-name': '%E4' }),
  ],
])('reads null with %s', (_, headers) => {
  expect(readRoomUser(headers)).toBeNull();
});
