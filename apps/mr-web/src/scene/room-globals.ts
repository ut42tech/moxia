import type { World } from '@iwsdk/core';
import type { RoomLink } from '../room/room-link';

/** The room link `startScene` puts on the world, for systems (they are built by IWSDK). */
export function roomLinkOf(world: World): RoomLink {
  const link = world.globals.room as RoomLink | undefined;
  if (link === undefined) throw new Error('startScene did not set world.globals.room');
  return link;
}
