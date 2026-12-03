import { expect, test } from 'vite-plus/test';
import type { Pose } from '@moxia/protocol';
import { HeadSender } from './head-sender';

const at = (x: number, yawDeg = 0): Pose => {
  const half = ((yawDeg / 180) * Math.PI) / 2;
  return { position: [x, 1.6, 0], quaternion: [0, Math.sin(half), 0, Math.cos(half)] };
};

function setup() {
  const sent: Pose[] = [];
  return { sent, sender: new HeadSender((pose) => sent.push(pose)) };
}

test('the first pose is sent at once', () => {
  const { sent, sender } = setup();
  sender.update(at(0), 0);
  expect(sent).toEqual([at(0)]);
});

test('at most 20 a second while moving', () => {
  const { sent, sender } = setup();
  sender.update(at(0), 0);
  sender.update(at(0.1), 10);
  expect(sent).toHaveLength(1);
  sender.update(at(0.2), 50);
  expect(sent).toEqual([at(0), at(0.2)]);
});

test('a move under 1 mm and a turn under 0.5° wait for the heartbeat', () => {
  const { sent, sender } = setup();
  sender.update(at(0), 0);
  sender.update(at(0.0005, 0.3), 100);
  expect(sent).toHaveLength(1);
  sender.update(at(0.0005, 0.3), 1000);
  expect(sent).toHaveLength(2);
});

test('a 1 mm move or a 1° turn after 60 ms is sent', () => {
  const { sent, sender } = setup();
  sender.update(at(0), 0);
  sender.update(at(0.0011), 60);
  sender.update(at(0.0011, 1), 120);
  expect(sent).toHaveLength(3);
});

test('an unchanged pose is sent again after a second', () => {
  const { sent, sender } = setup();
  sender.update(at(0), 0);
  sender.update(at(0), 999);
  expect(sent).toHaveLength(1);
  sender.update(at(0), 1000);
  expect(sent).toHaveLength(2);
});

test('a pose with a non-finite number is never sent (the room would drop the connection)', () => {
  const { sent, sender } = setup();
  sender.update({ position: [Number.NaN, 1.6, 0], quaternion: [0, 0, 0, 1] }, 0);
  sender.update({ position: [0, 1.6, 0], quaternion: [0, Infinity, 0, 1] }, 2000);
  expect(sent).toEqual([]);
});
