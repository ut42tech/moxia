# 0004: Run the backend on Cloudflare

- Status: Accepted; data placement amended by 0010; local development amended by 0016;
  `cf` CLI proposed by 0021
- Date: 2026-11-27
- Supersedes: 0002

## Context

The backend has to keep per-room state with WebSocket clients, host one personal agent per
user, call speech, language and image models, and store users, logs and generated media.
ADR 0002 chose a single local Node process so lab sessions would not depend on the cloud.
That benefit is smaller than it looked: every model call is a cloud API, and co-location
itself relies on Meta's shared spatial anchors. A local server also needs its own TLS
certificates, since WebXR requires HTTPS.

## Decision

- Run services as Cloudflare Workers, with Hono for HTTP routing inside a Worker.
- One Durable Object per room (WebSocket hibernation, SQLite storage).
- One Agent per user with the Cloudflare Agents SDK (built on Durable Objects).
- D1 for users, the room list and other relational data, R2 for generated images, Workflows for long
  generation jobs when needed.
- Serve the web apps as Workers static assets.
- Develop locally with Wrangler / the Cloudflare Vite plugin (workerd), test with Vitest's
  Workers pool.
- Three environments:
  - **local**: the main debugging loop. Services run locally in workerd; headsets on the lab
    LAN load the app from the developer machine. WebXR and `wss` need a secure context, so
    the dev server serves HTTPS (e.g. a locally trusted certificate) or the headset reaches
    it as `localhost` over USB port forwarding. Serving the app and proxying the services
    from one dev origin keeps a single certificate and no CORS.
  - **preview**: optional per-branch deploys on Cloudflare, for tests away from the
    developer machine.
  - **production**: on a custom domain.

## Alternatives

- Single local Node + Hono process (ADR 0002): no cloud account, but per-room state,
  persistence, TLS and deploys are all hand-made.
- A game-networking server (e.g. Colyseus): good room sync, but no agents, storage or AI
  routing, and a second runtime to host.

## Consequences

- Sessions need internet access (already true for model calls).
- Services follow Workers limits (CPU time per request, no long-running processes outside
  Durable Objects).
- Hono code from the skeleton carries over; `@hono/node-server` and the Node type-stripping
  convention in `AGENTS.md` go away when `services/` is created.
