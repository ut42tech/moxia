# 0002: Server on Node.js + Hono

- Status: Proposed (revisit before the first multi-user feature)
- Date: 2026-11-26

## Context

A server is needed for room state sync between headsets and for LLM calls,
so that API keys never reach the client. Experiments run in a lab on a local network.

## Decision

Start with a single Node.js process using Hono. Run TypeScript directly with Node type stripping.

## Alternatives

- Cloudflare Workers + Durable Objects: good fit for per-room state, but adds deploy and
  network dependency to in-lab experiments.
- A game-networking framework (e.g. Colyseus): more structure than needed for a few users.

## Consequences

- Runs on a laptop or the lab server with no cloud dependency.
- Hono's `fetch` API keeps a later move to Workers cheap if hosting is needed.
