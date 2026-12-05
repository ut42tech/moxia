import { describe, expect, test } from 'vite-plus/test';
import {
  encodeClientMessage,
  encodeServerMessage,
  parseClientMessage,
  parseServerMessage,
  AUDIO_SAMPLE_RATE,
  MAX_AGENT_OUTPUT_LENGTH,
  MAX_AUDIO_FRAME_BYTES,
  PROTOCOL_VERSION,
  SUMMARY_CLIENT_WAIT_MS,
  SUMMARY_IN_FLIGHT_MS,
  SUMMARY_TIMEOUT_MS,
  TEST_OBJECT_ID,
  type ClientMessage,
} from './index';

const pose = { position: [0, 1.6, 0], quaternion: [0, 0, 0, 1] };
const json = (value: unknown) => JSON.stringify(value);

describe('parseClientMessage', () => {
  test('accepts a hello for the current protocol version', () => {
    expect(PROTOCOL_VERSION).toBe(4);
    expect(parseClientMessage('{"type":"hello","protocol":4}')).toEqual({
      type: 'hello',
      protocol: 4,
    });
  });

  test.each([['not json'], ['{"type":"hello","protocol":3}'], ['{"type":"nope"}'], ['[]'], ['']])(
    'returns null for %j',
    (data) => {
      expect(parseClientMessage(data)).toBeNull();
    },
  );

  test.each([
    ['space with a uuid', { type: 'space', uuid: 'U1' }],
    ['space without one', { type: 'space', uuid: null }],
    ['head', { type: 'head', ...pose }],
    ['grab', { type: 'grab', itemId: TEST_OBJECT_ID }],
    ['move', { type: 'move', itemId: TEST_OBJECT_ID, ...pose }],
    ['release', { type: 'release', itemId: TEST_OBJECT_ID, ...pose }],
  ])('accepts %s', (_, msg) => {
    expect(parseClientMessage(json(msg))).toEqual(msg);
  });

  // JSON has no NaN or Infinity; they arrive as null (JSON.stringify) or as huge numbers.
  test.each([
    ['a null coordinate', { type: 'head', position: [0, null, 0], quaternion: [0, 0, 0, 1] }],
    ['an infinite coordinate', '{"type":"head","position":[0,1e999,0],"quaternion":[0,0,0,1]}'],
    ['two coordinates', { type: 'head', position: [0, 0], quaternion: [0, 0, 0, 1] }],
    ['a three-part quaternion', { type: 'head', position: [0, 0, 0], quaternion: [0, 0, 1] }],
    ['an unknown item', { type: 'grab', itemId: 'other' }],
    ['an empty uuid', { type: 'space', uuid: '' }],
    ['a 129-character uuid', { type: 'space', uuid: 'x'.repeat(129) }],
  ])('refuses %s', (_, msg) => {
    expect(parseClientMessage(typeof msg === 'string' ? msg : json(msg))).toBeNull();
  });
});

describe('encodeClientMessage', () => {
  test('encodes a head that parses back to the same object', () => {
    const msg = {
      type: 'head',
      position: [0, 1.6, 0],
      quaternion: [0, 0, 0, 1],
    } satisfies ClientMessage;
    expect(parseClientMessage(encodeClientMessage(msg))).toEqual(msg);
  });
});

describe('encodeServerMessage', () => {
  test('encodes a welcome that parses back to the same object', () => {
    const msg = { type: 'welcome', protocol: 4, roomId: 'r1', connectionId: 'c1' } as const;
    expect(JSON.parse(encodeServerMessage(msg))).toEqual(msg);
  });
});

describe('parseServerMessage', () => {
  test('accepts a welcome with the connection id', () => {
    const msg = { type: 'welcome', protocol: 4, roomId: 'r1', connectionId: 'c1' };
    expect(parseServerMessage(json(msg))).toEqual(msg);
  });

  test('accepts another participant’s head', () => {
    const msg = { type: 'head', connectionId: 'c2', ...pose };
    expect(parseServerMessage(json(msg))).toEqual(msg);
  });

  test.each([
    ['held', 'c1'],
    ['free', null],
  ])('accepts an item that is %s', (_, heldBy) => {
    const msg = { type: 'item', itemId: TEST_OBJECT_ID, ...pose, heldBy };
    expect(parseServerMessage(json(msg))).toEqual(msg);
  });

  test.each([
    ['not json'],
    ['{"type":"welcome","protocol":4,"roomId":"r1"}'],
    ['{"type":"hello","protocol":2}'],
  ])('returns null for %j', (data) => {
    expect(parseServerMessage(data)).toBeNull();
  });
});

describe('participants', () => {
  const entry = { connectionId: 'c1', userId: 'u1', name: '上原拓也', space: 'U1' };

  test('a participants message parses, with each entry’s shared space', () => {
    const msg = { type: 'participants', participants: [entry, { ...entry, space: null }] };
    expect(parseServerMessage(json(msg))).toEqual(msg);
  });

  test('an entry without connectionId is refused', () => {
    const msg = { type: 'participants', participants: [{ userId: 'u1', name: 'A', space: null }] };
    expect(parseServerMessage(json(msg))).toBeNull();
  });
});

describe('speech (spec 0005)', () => {
  test.each([
    ['mic on', { type: 'mic', on: true }],
    ['mic off', { type: 'mic', on: false }],
    ['speech end', { type: 'speech-end' }],
  ])('a client %s message parses', (_, msg) => {
    expect(parseClientMessage(json(msg))).toEqual(msg);
  });

  test('a mic message without on is refused', () => {
    expect(parseClientMessage('{"type":"mic"}')).toBeNull();
  });

  test('a caption round-trips', () => {
    const msg = {
      type: 'caption',
      connectionId: 'c1',
      utteranceId: 'u1',
      text: 'こんにちは',
      final: false,
    } as const;
    expect(parseServerMessage(encodeServerMessage(msg))).toEqual(msg);
  });

  test('a caption longer than 2000 characters is refused', () => {
    const msg = {
      type: 'caption',
      connectionId: 'c1',
      utteranceId: 'u1',
      text: 'あ'.repeat(2001),
      final: true,
    };
    expect(parseServerMessage(json(msg))).toBeNull();
  });

  test('audio is 16 kHz, at most 200 ms per frame', () => {
    expect(AUDIO_SAMPLE_RATE).toBe(16000);
    expect(MAX_AUDIO_FRAME_BYTES).toBe(6400);
  });
});

describe('agent summary (spec 0009)', () => {
  const requestId = '3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b';

  test('a summary request with a uuid parses', () => {
    const msg = { type: 'summary-request', requestId };
    expect(parseClientMessage(json(msg))).toEqual(msg);
  });

  test.each([
    ['no requestId', { type: 'summary-request' }],
    ['a non-uuid requestId', { type: 'summary-request', requestId: 'abc' }],
  ])('a summary request with %s is refused', (_, msg) => {
    expect(parseClientMessage(json(msg))).toBeNull();
  });

  test.each(['streaming', 'done', 'error'])('an agent output with status %s parses', (status) => {
    const msg = { type: 'agent-output', requestId, kind: 'summary', status, text: 'まとめ' };
    expect(parseServerMessage(json(msg))).toEqual(msg);
  });

  test('an agent output of the longest text parses, one more is refused', () => {
    const msg = { type: 'agent-output', requestId, kind: 'summary', status: 'done' };
    expect(MAX_AGENT_OUTPUT_LENGTH).toBe(8000);
    expect(parseServerMessage(json({ ...msg, text: 'a'.repeat(8000) }))).not.toBeNull();
    expect(parseServerMessage(json({ ...msg, text: 'a'.repeat(8001) }))).toBeNull();
  });

  test('a summary ends at the agent first, then the room, then the client', () => {
    expect(SUMMARY_TIMEOUT_MS).toBeLessThan(SUMMARY_IN_FLIGHT_MS);
    expect(SUMMARY_IN_FLIGHT_MS).toBeLessThan(SUMMARY_CLIENT_WAIT_MS);
  });

  test('an agent output of another kind is refused', () => {
    const msg = { type: 'agent-output', requestId, kind: 'image', status: 'done', text: '' };
    expect(parseServerMessage(json(msg))).toBeNull();
  });
});
