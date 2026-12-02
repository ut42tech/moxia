import { expect, test } from 'vite-plus/test';
import { roomIdIn, withRoomId } from './room-address';

const id = '0f8fad5b-d9cb-469f-a165-70867728950e';

test('reads the room id from ?room=', () => {
  expect(roomIdIn(`https://app.test/?room=${id}`)).toBe(id);
  expect(roomIdIn('https://app.test/')).toBeNull();
});

test('ignores a value that is not a room id', () => {
  expect(roomIdIn('https://app.test/?room=wiring')).toBeNull();
});

test('sets and clears ?room= and keeps the rest of the address', () => {
  const set = withRoomId('https://app.test/path?x=1#h', id);
  expect(set).toBe(`https://app.test/path?x=1&room=${id}#h`);
  expect(withRoomId(set, null)).toBe('https://app.test/path?x=1#h');
});
