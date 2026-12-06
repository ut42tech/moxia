import { expect, test } from 'vite-plus/test';
import type { GalleryItem } from '../room/gallery';
import { slotText, sharedByText } from './gallery-text';

const item = (over: Partial<GalleryItem>): GalleryItem => ({
  key: 'k',
  imageId: 'i',
  status: 'done',
  reason: null,
  prompt: '',
  roomId: 'r',
  roomTitle: null,
  requestedAt: 0,
  ...over,
});

test('each slot says what it is in Japanese; a picture says nothing', () => {
  expect(slotText(item({ status: 'pending' }))).toBe('描いています…');
  expect(slotText(item({ status: 'error', reason: 'busy' }))).toBe('同時に描けるのは10枚までです');
  expect(slotText(item({ status: 'error', reason: 'no-conversation' }))).toBe(
    'まだ会話がありません。',
  );
  expect(slotText(item({ status: 'error', reason: 'failed' }))).toBe('描けませんでした');
  expect(slotText(item({}))).toBeNull();
});

test('who shared a panel', () => {
  expect(sharedByText('上原')).toBe('上原さんが共有');
});
