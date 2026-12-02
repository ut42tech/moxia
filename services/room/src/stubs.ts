import type { AgentRpc } from '@moxia/protocol/rpc';

/**
 * The AGENT binding points at another Worker, so its stub is untyped.
 * This is the one place the RPC contract meets that binding.
 */
export function agentStub(env: Env, name: string): AgentRpc {
  // Missing only in a bootstrap deploy (cloudflare.config.ts), before agent exists.
  if (!env.AGENT)
    throw new Error('AGENT binding missing: deploy room again without --mode bootstrap');
  return env.AGENT.getByName(name) as unknown as AgentRpc;
}
