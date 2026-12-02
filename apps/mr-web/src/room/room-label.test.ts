import { expect, test } from 'vite-plus/test';
import { roomLabel } from './room-label';

const base = { id: 'a', createdAt: Date.UTC(2026, 11, 2, 5, 30), lastActiveAt: 0 };

test('a titled room is shown by its title', () => {
  expect(roomLabel({ ...base, title: '研究室' })).toBe('研究室');
});

test('an untitled room is shown by its creation time in the viewer time zone', () => {
  expect(roomLabel({ ...base, title: null }, 'Asia/Tokyo')).toBe('12月2日 14:30');
});
