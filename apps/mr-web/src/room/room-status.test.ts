import { expect, test } from 'vite-plus/test';
import { panelText } from './panel-text';
import { linkStatus, statusLines, type StatusInput } from './room-status';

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
  summary: 'none',
};

test('before mixed reality it keeps the lines the end-to-end tests read', () => {
  expect(statusLines(base)).toEqual([
    'room: 研究室',
    '✓ room hello: welcome from room r1',
    'participants: A, B',
    'space: not in mixed reality',
    'summary: none',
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
  expect(lines.slice(4, 6)).toEqual([
    'head: B (1.00, 1.50, -0.50)',
    'object: (0.30, 1.20, -0.80) held by B',
  ]);
  expect(statusLines({ ...base, item: { position: [0, 1, -1], holderName: null } }).at(-2)).toBe(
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
    outputs: { latest: { requestId: 'q', kind: 'summary', status: 'streaming', text: '' } },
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
    summary: 'streaming',
  });
});

test('the window’s Status page uses ASCII only: the state, the uuid and how many are in the room', () => {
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
  expect(lines.slice(-3, -1)).toEqual(['mic: on', 'caption: A: こんにちは']);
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

test.each(['none', 'streaming', 'done', 'error'] as const)(
  'the last line is the latest summary’s status: %s (spec 0009)',
  (summary) => {
    expect(statusLines({ ...base, summary }).at(-1)).toBe(`summary: ${summary}`);
  },
);

test('linkStatus reports no summary before the first output', () => {
  const link = {
    hello: null,
    participants: null,
    alignment: null,
    uuid: null,
    heads: new Map(),
    item: null,
    nameOf: (id: string) => id,
    captions: { all: () => [] },
    outputs: { latest: null },
  } as unknown as Parameters<typeof linkStatus>[0];
  expect(linkStatus(link, 'r').summary).toBe('none');
  const done = { ...link, outputs: { latest: { status: 'done' } } } as typeof link;
  expect(linkStatus(done, 'r').summary).toBe('done');
});

test('the user window’s place, size and page, for the end-to-end tests (spec 0010)', () => {
  expect(statusLines({ ...base, window: null }).at(-1)).toBe('window: hidden');
  const shown = {
    position: [0, 1.45, -0.55] as const,
    widthM: 0.4,
    heightM: 0.36,
    page: 'summary',
  };
  expect(statusLines({ ...base, window: shown }).at(-1)).toBe(
    'window: (0.00, 1.45, -0.55) 0.40×0.36 summary',
  );
  expect(statusLines(base).some((line) => line.startsWith('window'))).toBe(false);
});

test('each shared panel: where it and its controls are, its width, and whether it asks to delete', () => {
  const lines = statusLines({
    ...base,
    panels: [
      {
        itemId: 'abcdef12-0000-4000-8000-000000000000',
        position: [0, 1.65, 1.1],
        delete: [0.25, 1.9, 1.1],
        confirmDelete: [-0.1, 1.6, 1.1],
        cancel: [0.1, 1.6, 1.1],
        bar: [0, 1.3, 1.1],
        resize: [0.32, 1.42, 1.1],
        width: 0.6,
        confirming: false,
      },
    ],
  });
  expect(lines).toContain(
    'panel: abcdef12 (0.00, 1.65, 1.10) delete (0.25, 1.90, 1.10) confirm-delete (-0.10, 1.60, 1.10) cancel (0.10, 1.60, 1.10) bar (0.00, 1.30, 1.10) resize (0.32, 1.42, 1.10) width 0.60 asking no',
  );
  expect(statusLines({ ...base, panels: [] })).toContain('panels: none');
});

test('the window’s gallery page and its Share buttons', () => {
  expect(statusLines({ ...base, gallery: { label: '1/2', shares: [[0.1, 1.2, -0.5]] } })).toContain(
    'gallery: 1/2 share-0 (0.10, 1.20, -0.50)',
  );
});

test('the gallery’s share confirmation, while it asks', () => {
  expect(
    statusLines({
      ...base,
      gallery: {
        label: '1/1',
        shares: [],
        asking: { yes: [0, 1, -0.5], no: [0.2, 1, -0.5] },
      },
    }),
  ).toContain('gallery: 1/1 share-yes (0.00, 1.00, -0.50) share-no (0.20, 1.00, -0.50)');
});
