import { expect, test } from 'vite-plus/test';
import { linkStatus, panelText, statusLines, type StatusInput } from './room-status';

const base: StatusInput = {
  roomLabel: '研究室',
  hello: 'welcome from room r1',
  participants: ['A', 'B'],
  alignment: null,
  uuid: null,
  note: null,
  heads: [],
  item: null,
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
    note: 'shared: granted, space ok',
    heads: new Map([['b', { position: [1, 1.5, -0.5], quaternion: [0, 0, 0, 1] }]]),
    item: { itemId: 'test-object', position: [0, 1, -1], quaternion: [0, 0, 0, 1], heldBy: 'b' },
    nameOf: (id: string) => (id === 'b' ? 'B' : id),
  } as unknown as Parameters<typeof linkStatus>[0];
  expect(linkStatus(link, '研究室')).toEqual({
    roomLabel: '研究室',
    hello: 'welcome from room r1',
    participants: ['A', 'B'],
    alignment: 'local',
    uuid: null,
    note: 'shared: granted, space ok',
    heads: [{ name: 'B', position: [1, 1.5, -0.5] }],
    item: { position: [0, 1, -1], holderName: 'B' },
  });
});

test('the hand panel uses ASCII only: the state, the uuid and how many are in the room', () => {
  expect(panelText({ ...base, alignment: 'pending', uuid: 'U1' })).toEqual({
    state: 'ALIGNING',
    uuid: 'space U1',
    note: '',
    people: '2 in room',
  });
  expect(panelText({ ...base, alignment: 'aligned', uuid: 'U1' }).state).toBe('ALIGNED (shared)');
  expect(panelText({ ...base, alignment: 'local' })).toMatchObject({
    state: 'NOT CO-LOCATED',
    uuid: 'space -',
  });
  expect(panelText({ ...base, participants: null }).people).toBe('joining...');
  expect(panelText({ ...base, hello: new Error('closed') }).people).toBe('disconnected');
});

test('how the shared space request went follows the space line and is on the panel', () => {
  const note = 'shared: not granted, NotSupportedError: no';
  const lines = statusLines({ ...base, alignment: 'local', note });
  expect(lines.slice(3, 5)).toEqual(['space: 同じ場所にいません (-)', note]);
  expect(panelText({ ...base, alignment: 'local', note }).note).toBe(note);
  expect(panelText(base).note).toBe('');
});
