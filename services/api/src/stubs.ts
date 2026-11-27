import type { AgentRpc, RoomRpc } from '@moxia/protocol/rpc';

/*
 * ROOM and AGENT point at other Workers, so their stubs are untyped.
 * This is the one place the RPC contracts meet those bindings.
 */

export function roomStub(env: Env, name: string): RoomRpc & DurableObjectStub {
  return env.ROOM.getByName(name) as unknown as RoomRpc & DurableObjectStub;
}

export function agentStub(env: Env, name: string): AgentRpc {
  return env.AGENT.getByName(name) as unknown as AgentRpc;
}
