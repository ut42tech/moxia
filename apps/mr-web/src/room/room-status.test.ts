import { expect, test } from 'vite-plus/test';
import { linkStatus, panelText, statusLines, type StatusInput } from './room-status';

const base: StatusInput = {
  roomLabel: '研究室',
  hello: 'welcome from room r1',
  participants: ['A', 'B'],
  alignment: null,
  uuid: null,
  heads: [],
  item: null,
  mic: null,
  depth: null,
  captions: [],
};

test('before mixed reality it keeps the lines the end-to-end tests read', () => {
  expect(statusLines(base)).toEqual([
    'room: 研究室',
    '✓ room hello: welcome from room r1',
    'participants: A, B',
    'space: not in mixed reality',
  ]);
});

test('a hello still waiting or failed, and no list yet', () => {
  expect(statusLines({ ...base, hello: null, participants: null }).slice(1, 3)).toEqual([
    '… room hello',
    'participants: …',
  ]);
  expect(statusLines({ ...base, hello: new Error('closed') })[1]).toBe(
    '✗ room hello: Error: closed',
  );
});

test.each([
  ['local', null, 'space: 同じ場所にいません (-)'],
  ['pending', 'T1', 'space: 位置合わせ中 (T1)'],
  ['aligned', 'U1', 'space: 共有空間で位置合わせ済み (U1)'],
] as const)('%s shows its label and uuid', (alignment, uuid, line) => {
  expect(statusLines({ ...base, alignment, uuid })[3]).toBe(line);
});

test('heads and the object, rounded to centimetres', () => {
  const lines = statusLines({
    ...base,
    alignment: 'local',
    heads: [{ name: 'B', position: [1, 1.5049, -0.5] }],
    item: { position: [0.3, 1.2, -0.8], holderName: 'B' },
  });
  expect(lines.slice(4)).toEqual([
    'head: B (1.00, 1.50, -0.50)',
    'object: (0.30, 1.20, -0.80) held by B',
  ]);
  expect(statusLines({ ...base, item: { position: [0, 1, -1], holderName: null } }).at(-1)).toBe(
    'object: (0.00, 1.00, -1.00) free',
  );
});

test('linkStatus names heads and the holder, and leaves out its own connection', () => {
  const link = {
    hello: 'welcome from room r1',
    participants: [
      { connectionId: 'self', userId: 'u1', name: 'A', space: null },
      { connectionId: 'b', userId: 'u2', name: 'B', space: null },
    ],
    alignment: 'local' as const,
    uuid: null,
    heads: new Map([['b', { position: [1, 1.5, -0.5], quaternion: [0, 0, 0, 1] }]]),
    item: { itemId: 'test-object', position: [0, 1, -1], quaternion: [0, 0, 0, 1], heldBy: 'b' },
    nameOf: (id: string) => (id === 'b' ? 'B' : id),
    captions: { all: () => [{ connectionId: 'b', text: 'こんにちは', final: false }] },
  } as unknown as Parameters<typeof linkStatus>[0];
  expect(linkStatus(link, '研究室', 'on', true)).toEqual({
    roomLabel: '研究室',
    hello: 'welcome from room r1',
    participants: ['A', 'B'],
    alignment: 'local',
    uuid: null,
    heads: [{ name: 'B', position: [1, 1.5, -0.5] }],
    item: { position: [0, 1, -1], holderName: 'B' },
    mic: 'on',
    depth: true,
    captions: [{ name: 'B', text: 'こんにちは' }],
  });
});

test('the hand panel uses ASCII only: the state, the uuid and how many are in the room', () => {
  expect(panelText({ ...base, alignment: 'pending', uuid: 'U1' })).toEqual({
    mic: 'MIC -',
    state: 'ALIGNING',
    uuid: 'space U1',
    people: '2 in room',
    depth: 'DEPTH -',
  });
  expect(panelText({ ...base, alignment: 'aligned', uuid: 'U1' }).state).toBe('ALIGNED (shared)');
  expect(panelText({ ...base, alignment: 'local' })).toMatchObject({
    state: 'NOT CO-LOCATED',
    uuid: 'space -',
  });
  expect(panelText({ ...base, participants: null }).people).toBe('joining...');
  expect(panelText({ ...base, hello: new Error('closed') }).people).toBe('disconnected');
});

test('the microphone and captions get their own lines', () => {
  const lines = statusLines({
    ...base,
    mic: 'on',
    captions: [{ name: 'A', text: 'こんにちは' }],
  });
  expect(lines.slice(-2)).toEqual(['mic: on', 'caption: A: こんにちは']);
});

test.each([
  [null, 'MIC -'],
  ['on', 'MIC ON'],
  ['off', 'MIC OFF - press to turn on'],
  ['unavailable', 'MIC UNAVAILABLE'],
] as const)('the panel shows the microphone %s as %j', (mic, text) => {
  expect(panelText({ ...base, mic }).mic).toBe(text);
});

test.each([
  [null, 'DEPTH -'],
  [true, 'DEPTH ON'],
  [false, 'DEPTH OFF'],
] as const)('the panel shows depth %s as %j (spec 0007)', (depth, text) => {
  expect(panelText({ ...base, depth }).depth).toBe(text);
});

test('in mixed reality the status says whether depth is on, after the space (spec 0007)', () => {
  const lines = statusLines({ ...base, alignment: 'local', depth: false });
  expect(lines[4]).toBe('depth: off');
  expect(statusLines({ ...base, alignment: 'local', depth: true })[4]).toBe('depth: on');
  expect(statusLines(base).some((line) => line.startsWith('depth:'))).toBe(false);
});
