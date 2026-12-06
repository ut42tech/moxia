import { expect, test } from 'vite-plus/test';
import type { ClientMessage, ItemState, Pose } from '@moxia/protocol';
import { ItemMover } from './item-mover';

const at = (x: number): Pose => ({ position: [x, 1, -1], quaternion: [0, 0, 0, 1] });
const state = (heldBy: string | null, x = 0): ItemState => ({
  itemId: 'test-object',
  ...at(x),
  heldBy,
  content: { kind: 'cube' },
});

function setup() {
  const sent: ClientMessage[] = [];
  const mover = new ItemMover(
    (msg) => sent.push(msg),
    () => 'me',
  );
  return { sent, mover };
}

test('a local grab asks the room for the item', () => {
  const { sent, mover } = setup();
  mover.grabbed();
  expect(sent).toEqual([{ type: 'grab', itemId: 'test-object' }]);
});

test('no move is sent before the room names this client the holder', () => {
  const { sent, mover } = setup();
  mover.grabbed();
  mover.moved(at(0.1), 100);
  expect(sent).toHaveLength(1);
  expect(mover.itemChanged(state('me'))).toBe('mine');
  mover.moved(at(0.2), 200);
  expect(sent.at(-1)).toEqual({ type: 'move', itemId: 'test-object', ...at(0.2) });
});

test('moves are sent at most 20 times a second', () => {
  const { sent, mover } = setup();
  mover.grabbed();
  mover.itemChanged(state('me'));
  mover.moved(at(0.1), 100);
  mover.moved(at(0.2), 120);
  mover.moved(at(0.3), 150);
  expect(sent.filter((m) => m.type === 'move')).toHaveLength(2);
});

test('a grab the room gave to someone else is refused', () => {
  const { mover } = setup();
  mover.grabbed();
  expect(mover.itemChanged(state('other'))).toBe('refused');
  expect(mover.itemChanged(state('other', 0.5))).toBe('follow');
});

test('a release is sent only while holding, with where it was let go', () => {
  const { sent, mover } = setup();
  mover.released(at(0));
  expect(sent).toEqual([]);
  mover.grabbed();
  mover.itemChanged(state('me'));
  mover.released(at(0.4));
  expect(sent.at(-1)).toEqual({ type: 'release', itemId: 'test-object', ...at(0.4) });
  expect(mover.itemChanged(state(null, 0.4))).toBe('follow');
});

test('someone else holding it, or nobody, means follow the room', () => {
  const { mover } = setup();
  expect(mover.itemChanged(state('other'))).toBe('follow');
  expect(mover.itemChanged(state(null))).toBe('follow');
});

test('let go before the room answered: the late grant is released at once', () => {
  const { sent, mover } = setup();
  mover.grabbed();
  mover.released(at(0.1));
  expect(mover.itemChanged(state('me', 0.1))).toBe('follow');
  expect(sent.at(-1)).toEqual({ type: 'release', itemId: 'test-object', ...at(0.1) });
});

test('non-finite poses are not sent; a release falls back to the last good pose', () => {
  const { sent, mover } = setup();
  mover.grabbed();
  mover.itemChanged(state('me'));
  mover.moved(at(0.2), 100);
  mover.moved({ position: [Number.NaN, 1, -1], quaternion: [0, 0, 0, 1] }, 200);
  expect(sent.filter((m) => m.type === 'move')).toHaveLength(1);
  mover.released({ position: [0, Infinity, -1], quaternion: [0, 0, 0, 1] });
  expect(sent.at(-1)).toEqual({ type: 'release', itemId: 'test-object', ...at(0.2) });
});

test('move echoes that arrive after a release are ignored, not taken as a late grant', () => {
  const { sent, mover } = setup();
  mover.grabbed();
  mover.itemChanged(state('me'));
  mover.moved(at(0.2), 100);
  mover.released(at(0.3));
  const count = sent.length;
  expect(mover.itemChanged(state('me', 0.2))).toBe('ignore');
  expect(sent.length).toBe(count);
  expect(mover.itemChanged(state(null, 0.3))).toBe('follow');
});

test('a mover for a panel sends that panel’s id', () => {
  const sent: ClientMessage[] = [];
  const mover = new ItemMover(
    (m) => sent.push(m),
    () => 'self',
    'panel-1',
  );
  mover.grabbed();
  expect(sent).toEqual([{ type: 'grab', itemId: 'panel-1' }]);
});

test('a panel being resized sends its width with each move and with the release', () => {
  const { sent, mover } = setup();
  mover.grabbed();
  mover.itemChanged(state('me'));
  mover.moved(at(0.1), 100, 0.8);
  expect(sent.at(-1)).toEqual({ type: 'move', itemId: 'test-object', ...at(0.1), width: 0.8 });
  mover.released(at(0.2), 0.9);
  expect(sent.at(-1)).toEqual({ type: 'release', itemId: 'test-object', ...at(0.2), width: 0.9 });
});

test('a release with a pose that is not finite keeps the last width sent', () => {
  const { sent, mover } = setup();
  mover.grabbed();
  mover.itemChanged(state('me'));
  mover.moved(at(0.1), 100, 0.8);
  mover.released({ position: [Number.NaN, 0, 0], quaternion: [0, 0, 0, 1] }, 0.9);
  expect(sent.at(-1)).toEqual({ type: 'release', itemId: 'test-object', ...at(0.1), width: 0.8 });
});
