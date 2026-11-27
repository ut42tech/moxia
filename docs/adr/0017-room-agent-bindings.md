# 0017: Room and agent call each other through Durable Object bindings

- Status: Accepted (first deploy order unverified)
- Date: 2026-11-27

## Context

Architecture rule 2 says the room emits events ("utterance added") and the agent sends back
intents ("show this summary to its user") at its own pace. The rule did not say how an
intent gets back to the room. An agent may answer within a second, or after a Workflow
(ADR 0013) has run for minutes, and the room must stay free to hibernate in between.

## Decision

- The Room DO (`services/room`) has a Durable Object binding `AGENT` to `UserAgent` in
  `moxia-agent`. The Agent DO (`services/agent`) has a binding `ROOM` to `Room` in
  `moxia-room`.
- Each side calls RPC methods on the other. The room calls something like
  `agent.onEvent(event)`. The agent calls something like `room.deliverIntent(intent)`
  whenever it has one, including after a Workflow ends. No connection is held open.
- The contracts are TypeScript interfaces in `@moxia/protocol/rpc` (`RoomRpc`,
  `AgentRpc`). The services do not depend on each other's packages. Stubs from a binding
  to another Worker are untyped, so each service casts them in one place
  (`src/stubs.ts`).
- The scaffold only has wiring checks (`ping`, `pingRoom`, `pong`, `checkWiring`). The
  event and intent methods come with the first agent feature.

## Alternatives

| Alternative                                     | Why not                                                                                                         |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| The room passes a callback stub with each event | No reference cycle, but the callback dies when the call ends or the room hibernates, so long jobs cannot answer |
| The room keeps a WebSocket open to each agent   | The room cannot hibernate while it is open                                                                      |

## Consequences

- `moxia-room` and `moxia-agent` refer to each other. On the first deploy one of them
  binds to a script that does not exist yet. Deploy one first and check how Wrangler
  handles it; if it refuses, deploy one without its binding, then both.
- In local development both run in `api`'s dev server (ADR 0016), so the cycle never
  crosses processes. Tests check the full Room → Agent → Room round trip.
