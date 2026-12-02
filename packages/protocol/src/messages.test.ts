import { describe, expect, test } from 'vite-plus/test';
import { encodeServerMessage, parseClientMessage, parseServerMessage } from './index';

describe('parseClientMessage', () => {
  test('accepts a hello for the current protocol version', () => {
    expect(parseClientMessage('{"type":"hello","protocol":1}')).toEqual({
      type: 'hello',
      protocol: 1,
    });
  });

  test.each([['not json'], ['{"type":"hello","protocol":2}'], ['{"type":"nope"}'], ['[]'], ['']])(
    'returns null for %j',
    (data) => {
      expect(parseClientMessage(data)).toBeNull();
    },
  );
});

describe('encodeServerMessage', () => {
  test('encodes a welcome that parses back to the same object', () => {
    const msg = { type: 'welcome', protocol: 1, roomId: 'r1' } as const;
    expect(JSON.parse(encodeServerMessage(msg))).toEqual(msg);
  });
});

describe('parseServerMessage', () => {
  test('accepts a welcome', () => {
    expect(parseServerMessage('{"type":"welcome","protocol":1,"roomId":"r1"}')).toEqual({
      type: 'welcome',
      protocol: 1,
      roomId: 'r1',
    });
  });

  test.each([['not json'], ['{"type":"welcome","protocol":1}'], ['{"type":"hello","protocol":1}']])(
    'returns null for %j',
    (data) => {
      expect(parseServerMessage(data)).toBeNull();
    },
  );
});

describe('participants', () => {
  const entry = { connectionId: 'c1', userId: 'u1', name: '上原拓也' };

  test('a participants message parses', () => {
    const msg = { type: 'participants', participants: [entry] };
    expect(parseServerMessage(JSON.stringify(msg))).toEqual(msg);
  });

  test('an entry without connectionId is refused', () => {
    const msg = { type: 'participants', participants: [{ userId: 'u1', name: 'A' }] };
    expect(parseServerMessage(JSON.stringify(msg))).toBeNull();
  });
});
