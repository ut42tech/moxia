import type { AgentRpc } from '@moxia/protocol/rpc';

/**
 * The AGENT binding points at another Worker, so its stub is untyped.
 * This is the one place the RPC contract meets that binding.
 */
export function agentStub(env: Env, name: string): AgentRpc {
  return env.AGENT.getByName(name) as unknown as AgentRpc;
}
