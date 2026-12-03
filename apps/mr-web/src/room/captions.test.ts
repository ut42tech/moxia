import { expect, test } from 'vite-plus/test';
import type { CaptionMessage } from '@moxia/protocol';
import { Captions } from './captions';

const caption = (over: Partial<CaptionMessage> = {}): CaptionMessage => ({
  type: 'caption',
  connectionId: 'c1',
  utteranceId: 'u1',
  text: 'こんにちは',
  final: false,
  ...over,
});

function setup() {
  let now = 0;
  const captions = new Captions(() => now);
  return { captions, at: (ms: number) => (now = ms) };
}

test('keeps the latest caption of each connection', () => {
  const { captions } = setup();
  captions.apply(caption({ text: 'こん' }));
  captions.apply(caption({ text: 'こんにちは' }));
  expect(captions.current('c1')).toEqual({ text: 'こんにちは', final: false });
  expect(captions.current('c2')).toBeNull();
});

test('a final caption shows for 5 s', () => {
  const { captions, at } = setup();
  at(1000);
  captions.apply(caption({ final: true }));
  at(5999);
  expect(captions.current('c1')).toEqual({ text: 'こんにちは', final: true });
  at(6000);
  expect(captions.current('c1')).toBeNull();
});

test('the next utterance replaces a final caption at once', () => {
  const { captions } = setup();
  captions.apply(caption({ final: true }));
  captions.apply(caption({ utteranceId: 'u2', text: '次' }));
  expect(captions.current('c1')).toEqual({ text: '次', final: false });
});

test('an empty final clears the caption', () => {
  const { captions } = setup();
  captions.apply(caption());
  captions.apply(caption({ text: '', final: true }));
  expect(captions.current('c1')).toBeNull();
});

test('two connections of one user keep separate captions', () => {
  const { captions } = setup();
  captions.apply(caption({ connectionId: 'c1', text: '一' }));
  captions.apply(caption({ connectionId: 'c2', text: '二' }));
  expect(captions.current('c1')?.text).toBe('一');
  expect(captions.current('c2')?.text).toBe('二');
  expect(captions.all().map((c) => c.connectionId)).toEqual(['c1', 'c2']);
});

test('an empty final for another utterance does not clear the shown one', () => {
  const { captions } = setup();
  captions.apply(caption({ utteranceId: 'u1', text: '本物', final: true }));
  captions.apply(caption({ utteranceId: 'u2', text: '', final: true }));
  expect(captions.current('c1')).toEqual({ text: '本物', final: true });
});

test('an interim caption with no update for 10 s is dropped', () => {
  const { captions, at } = setup();
  at(1000);
  captions.apply(caption());
  at(10_999);
  expect(captions.current('c1')).not.toBeNull();
  at(11_000);
  expect(captions.current('c1')).toBeNull();
});
