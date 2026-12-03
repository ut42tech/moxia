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
  const shared = new SharedSpace(space, (uuid) => reported.push(uuid));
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
