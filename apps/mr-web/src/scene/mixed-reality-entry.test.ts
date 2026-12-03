import { expect, test, vi } from 'vite-plus/test';
import { MixedRealityEntry } from './mixed-reality-entry';

test('enter launches a session only while not in one', () => {
  const launch = vi.fn();
  const entry = new MixedRealityEntry(true, launch);
  entry.enter();
  expect(launch).toHaveBeenCalledTimes(1);
  entry.setActive(true);
  entry.enter();
  expect(launch).toHaveBeenCalledTimes(1);
  entry.setActive(false);
  entry.enter();
  expect(launch).toHaveBeenCalledTimes(2);
});

test('enter does nothing where mixed reality is not supported', () => {
  const launch = vi.fn();
  new MixedRealityEntry(false, launch).enter();
  expect(launch).not.toHaveBeenCalled();
});

test('tells subscribers when a session starts or ends, until they unsubscribe', () => {
  const entry = new MixedRealityEntry(true, () => {});
  const listener = vi.fn();
  const unsubscribe = entry.subscribe(listener);
  entry.setActive(true);
  expect(entry.active).toBe(true);
  entry.setActive(true);
  expect(listener).toHaveBeenCalledTimes(1);
  unsubscribe();
  entry.setActive(false);
  expect(listener).toHaveBeenCalledTimes(1);
  expect(entry.active).toBe(false);
});
