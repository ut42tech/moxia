import { describe, expect, test } from 'vite-plus/test';
import { isRoomId, renameRoomBody, roomTitle } from './index';

describe('roomTitle', () => {
  test('a title is trimmed', () => {
    expect(roomTitle.parse('  研究室ミーティング  ')).toBe('研究室ミーティング');
  });

  test.each([
    [''],
    ['   '],
    ['a\nb'],
    ['a\rb'],
    ['a\tb'],
    ['a\u2028b'],
    ['a\u2029b'],
    ['a\u0085b'],
    ['x'.repeat(81)],
  ])('title %j is refused', (t) => {
    expect(roomTitle.safeParse(t).success).toBe(false);
  });

  test('80 characters is the longest title', () => {
    expect(roomTitle.parse('あ'.repeat(80))).toHaveLength(80);
  });

  test('a rename body needs a title', () => {
    expect(renameRoomBody.safeParse({}).success).toBe(false);
    expect(renameRoomBody.parse({ title: ' 研究室 ' })).toEqual({ title: '研究室' });
  });
});

const uuid = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';

test('room ids are lowercase UUIDs', () => {
  expect(isRoomId(uuid)).toBe(true);
  for (const bad of ['r1', 'wiring', uuid.toUpperCase(), '']) {
    expect(isRoomId(bad)).toBe(false);
  }
});
