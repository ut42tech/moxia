import { expect, test } from 'vite-plus/test';
import type { Participant } from '@moxia/protocol';
import { readSpaceUuid, SharedSpace, type SpaceSource } from './shared-space';

/** A reference space stand-in: Quest Browser's shared space carries `UUId` and fires `reset`. */
function fakeSpace(uuid: string): SpaceSource & { reset(next: string): void } {
  const space = new EventTarget() as SpaceSource & { reset(next: string): void };
  space.UUId = uuid;
  space.reset = (next) => {
    space.UUId = next;
    space.dispatchEvent(new Event('reset'));
  };
  return space;
}

const SELF = 'self';
const person = (connectionId: string, space: string | null): Participant => ({
  connectionId,
  userId: connectionId,
  name: connectionId,
  space,
});

function setup(space: SpaceSource | null) {
  const reported: (string | null)[] = [];
  const shared = new SharedSpace(
    space,
    (uuid) => reported.push(uuid),
    () => () => {},
  );
  return { shared, reported };
}

test('reads UUId, else uuid, when it is a non-empty string', () => {
  expect(readSpaceUuid(null)).toBeNull();
  expect(readSpaceUuid(fakeSpace('U1'))).toBe('U1');
  const other = new EventTarget() as SpaceSource;
  other.uuid = 'U2';
  expect(readSpaceUuid(other)).toBe('U2');
  other.uuid = '';
  expect(readSpaceUuid(other)).toBeNull();
  expect(readSpaceUuid(new EventTarget())).toBeNull();
});

test('without a shared space it is local and reports none', () => {
  const { shared, reported } = setup(null);
  expect(shared.alignment).toBe('local');
  expect(reported).toEqual([null]);
});

test('with a space it starts pending and reports its uuid', () => {
  const { shared, reported } = setup(fakeSpace('U1'));
  expect(shared.alignment).toBe('pending');
  expect(shared.uuid).toBe('U1');
  expect(reported).toEqual(['U1']);
});

test('the only participant reporting a space is aligned; no space does not count', () => {
  const { shared } = setup(fakeSpace('U1'));
  shared.participantsChanged([person(SELF, 'U1'), person('b', null)], SELF);
  expect(shared.alignment).toBe('aligned');
});

test('another participant with the same uuid aligns it', () => {
  const { shared } = setup(fakeSpace('U1'));
  shared.participantsChanged([person(SELF, 'U1'), person('b', 'U2')], SELF);
  expect(shared.alignment).toBe('pending');
  shared.participantsChanged([person(SELF, 'U1'), person('b', 'U1')], SELF);
  expect(shared.alignment).toBe('aligned');
});

test('a reset aligns a later headset and reports the new uuid', () => {
  const space = fakeSpace('T');
  const { shared, reported } = setup(space);
  shared.participantsChanged([person(SELF, 'T'), person('b', 'U1')], SELF);
  expect(shared.alignment).toBe('pending');
  space.reset('U1');
  expect(shared.alignment).toBe('aligned');
  expect(shared.uuid).toBe('U1');
  expect(reported).toEqual(['T', 'U1']);
});

test('aligned stays aligned when someone with another uuid joins', () => {
  const { shared } = setup(fakeSpace('U1'));
  shared.participantsChanged([person(SELF, 'U1')], SELF);
  shared.participantsChanged([person(SELF, 'U1'), person('b', 'T')], SELF);
  expect(shared.alignment).toBe('aligned');
});

test('dispose reports no space and ignores later resets', () => {
  const space = fakeSpace('U1');
  const { shared, reported } = setup(space);
  shared.dispose();
  expect(reported).toEqual(['U1', null]);
  space.reset('U2');
  expect(shared.alignment).toBe('pending');
  expect(reported).toEqual(['U1', null]);
});

test('listeners hear every change of alignment or uuid', () => {
  const space = fakeSpace('T');
  const { shared } = setup(space);
  let changes = 0;
  shared.onChange(() => changes++);
  shared.participantsChanged([person(SELF, 'T'), person('b', 'U1')], SELF);
  expect(changes).toBe(0);
  space.reset('U1');
  expect(changes).toBe(1);
  space.reset('U3');
  expect(changes).toBe(2);
});

test('a shared space whose UUId is still empty is pending, not local, and waits for one', () => {
  const space = fakeSpace('');
  const { shared, reported } = setup(space);
  expect(shared.alignment).toBe('pending');
  expect(shared.uuid).toBeNull();
  expect(reported).toEqual([null]);
  // With no UUID yet, being the only one with a space does not align it.
  shared.participantsChanged([person(SELF, null), person('b', null)], SELF);
  expect(shared.alignment).toBe('pending');
  space.UUId = 'U1';
  shared.refresh();
  expect(reported).toEqual([null, 'U1']);
  shared.participantsChanged([person(SELF, 'U1'), person('b', null)], SELF);
  expect(shared.alignment).toBe('aligned');
});

test('a UUID that changes without a reset event is seen by refresh and counts as a reset', () => {
  const space = fakeSpace('T');
  const { shared, reported } = setup(space);
  shared.participantsChanged([person(SELF, 'T'), person('b', 'U1')], SELF);
  space.UUId = 'U1';
  shared.refresh();
  expect(shared.alignment).toBe('aligned');
  expect(reported).toEqual(['T', 'U1']);
});

test('a UUID that first appears is matched against the participants already known', () => {
  const space = fakeSpace('');
  const { shared } = setup(space);
  shared.participantsChanged([person(SELF, null), person('b', 'U1')], SELF);
  space.UUId = 'U1';
  shared.refresh();
  expect(shared.alignment).toBe('aligned');
});

test('it polls the UUID once a second until disposed', () => {
  const space = fakeSpace('');
  const ticks: (() => void)[] = [];
  let cancelled = false;
  const reported: (string | null)[] = [];
  const shared = new SharedSpace(
    space,
    (uuid) => reported.push(uuid),
    (ms, tick) => {
      expect(ms).toBe(1000);
      ticks.push(tick);
      return () => (cancelled = true);
    },
  );
  space.UUId = 'U1';
  ticks[0]();
  expect(shared.uuid).toBe('U1');
  shared.dispose();
  expect(cancelled).toBe(true);
});
