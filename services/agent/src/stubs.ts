import type { RoomRpc } from '@moxia/protocol/rpc';

/**
 * The ROOM binding points at another Worker, so its stub is untyped.
 * This is the one place the RPC contract meets that binding.
 */
export function roomStub(env: Env, name: string): RoomRpc {
  return env.ROOM.getByName(name) as unknown as RoomRpc;
}
