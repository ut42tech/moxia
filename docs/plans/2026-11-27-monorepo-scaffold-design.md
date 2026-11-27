# Monorepo scaffold: design

- Date: 2026-11-27
- Status: Draft (design, before the implementation plan)
- Related: `docs/architecture.md`, ADR 0004–0015

## Intent

The architecture is decided (ADR 0004–0015) but the repo still holds the earlier skeleton
(`apps/server` on Node, `packages/shared`, Biome). This work replaces it with the target
layout and configuration, so that feature work (spec 0001 first) starts on the right
structure instead of migrating later.

The end state is **empty but running**: every app and service exists, is wired to the
others as the architecture says, starts with one command, and passes CI. No feature is
built. Getting there also tests the one part of the toolchain that has not been tried: several
Workers with service and Durable Object bindings between them under `vp dev` (the Vite+
check in ADR 0006 ran only one Worker).

## Goals

- The layout of `docs/architecture.md`: `apps/mr-web`, `services/{auth,api,room,agent}`,
  `packages/protocol`. `apps/server`, `packages/shared` and Biome are removed.
- Toolchain per ADR 0006: pnpm workspaces + Vite+ (`vp dev/build/test/check`).
- Each service is a Worker that answers, with the bindings the architecture names already
  connected:
  - `api` → `auth` (service binding),
  - `api` → Room DO and `api` → Agent DO (Durable Object bindings; the agent is reachable
    from any client through `api`, e.g. for spec 0004),
  - Room DO → Agent DO and Agent DO → Room DO (Durable Object bindings in both directions;
    see "Room and agent call each other" below).
- A wiring check that proves it end to end from a headset:
  - in development, `GET /health` on `api` reports `api`, `auth` (through the service
    binding), a Room DO, an Agent DO, and a round trip Room → Agent → Room as reachable. In
    production `/health` reports only `api` itself and wakes no Durable Object;
  - a WebSocket to `api` is routed to a Room DO, which answers the `hello` message with
    `welcome` (both in `packages/protocol`, Zod).
  - `mr-web` (IWSDK template) shows the result of both, so it can be checked in the headset
    browser.
- One root command starts every dev server; CI runs check, test and build on every PR and
  on `main`.
- `AGENTS.md`, `README.md` and `docs/architecture.md` describe the new layout and commands.

## Non-goals

- Features: sign-in, rooms, poses, shared objects, speech, agent behaviour.
- Better Auth, and any D1, R2, Vectorize, Workflows or AI Gateway bindings. They are added
  by the feature that first needs them.
- Deploying. Connecting Workers Builds, DNS for `ut42tech.com` and Cloudflare secrets are
  done later. Production hosts may be written into the Wrangler configs, but nothing is
  deployed by this work.
- `apps/console` and `packages/room-client` (deferred in the architecture).

## Anti-goals

- Shortcuts that blur the boundaries: one Worker hosting several services, `api` serving
  the app's files, or an app proxying a service in production.
- Leftover skeleton code, or configuration for tools that are no longer used.
- Secrets or `.dev.vars` in the repo (the repo is public).
- Device or library names in directory or package names (`quest`, `iwsdk`).

## Decisions made in the conversation

### Each service on its own host; apps are static files

- Production hosts: `mr-web` at `moxia.ut42tech.com` (Workers static assets, no Worker
  code), `api` at `moxia-api.ut42tech.com`, `auth` at `moxia-auth.ut42tech.com` (ADR 0012).
  `room` and `agent` have no public host; they are reached only through bindings.
- Every client — web apps now, Unity or visionOS later, the console — calls the same `api`
  host. Adding an app changes nothing in `api`.
- `api` and `auth` allow the apps' origins with CORS, without credentials (bearer tokens,
  no cookies). WebSocket upgrades have no CORS, so `api` checks the `Origin` header against
  the same allow-list.
- Local development mirrors this: each app and each public service runs on its own HTTPS
  dev server and port, and the app reaches them cross-origin. CORS problems therefore show
  up in development.
- This amends ADR 0004 ("serving the app and proxying the services from one dev origin")
  and is recorded as a new ADR (0016) as part of this work.

Approaches considered:

| Approach                                                                      | Trade-off                                                                                                                                                            | Result                  |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| 1. One host per app; a thin Worker in each web app forwards `/api` to `api`   | One origin and no CORS, but `api`'s public address belongs to one app; every new web app needs its own forwarder, and native clients would depend on an app's host | Rejected                |
| 2. `api` on its own host, like `auth`                                         | CORS (simple, no credentials) and several dev servers; in return every client sees the same `api` and services and apps are uniformly separate                      | **Chosen**              |
| 3. `api` serves the app's files                                               | Fewest moving parts, but couples the app to the API                                                                                                                  | Dropped early           |

### Room and agent call each other through Durable Object bindings

How the agent's intents reach the room was undecided (architecture rule 2 says events go
one way and intents come back, but not by what path). Decided: the Room DO and the Agent DO
each have a Durable Object binding to the other and call RPC methods on it — the room calls
something like `agent.onEvent(event)`, and the agent calls something like
`room.deliverIntent(intent)` whenever it has one, even minutes later after a Workflow
(ADR 0013). No connection is held open, so the room can hibernate.

| Approach                                                             | Trade-off                                                                                                  | Result     |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------- |
| a. Bindings in both directions; each side calls the other            | A reference cycle between the `room` and `agent` Workers (first deploy order to be checked); no held state | **Chosen** |
| b. The room passes a callback with each event; the agent calls it    | No cycle, but the callback ends with the call or when the room hibernates, so long jobs cannot answer      | Rejected   |
| c. The room keeps a WebSocket open to each agent                     | The room cannot hibernate while it is open                                                                 | Rejected   |

This is recorded as a new ADR (0017) as part of this work. The method names above are
placeholders; the real interfaces come with the first agent feature.

### Other calls (proposed by the assistant, not objected to)

- `hello` / `welcome` is the first handshake of protocol version 1 and is kept by spec 0001.
  It carries over the shapes in `packages/shared` on purpose.
- The WebSocket route on `api` has its production shape and already checks `Origin`
  against the allow-list. The ticket check (ADR 0012) is added with spec 0003.
- The status view in `mr-web` is throwaway; spec 0001's UI replaces it.

- `auth` is an empty Worker on its own dev server and port, like production. Better Auth
  comes with spec 0003.
- Node 26 (current LTS; also the local version) everywhere: `engines`, a `.node-version`
  file, and CI.
- The skeleton (`apps/server`, `packages/shared`, `biome.json`, the Biome-based CI) is
  deleted, not kept alongside.

## Constraints

- ADR 0005: one Worker per domain object; pnpm workspace over `apps/*`, `services/*`,
  `packages/*`; workspace packages export source (no build step).
- ADR 0006 setup notes for `mr-web`: the `vite` peer warning from `@iwsdk/vite-plugin-dev`,
  moving `optimizeDeps.esbuildOptions` to `rolldownOptions` (or dropping it), and the IWSDK
  dev plugin's undeclared imports. For the last one, prefer declaring the missing packages
  over `shamefullyHoist`.
- ADR 0010: Room and Agent are the only Durable Objects; Agent uses the Agents SDK.
- ADR 0011: GitHub Actions runs the checks; Workers Builds deploys later, one Worker per
  root directory, so each service must build from its own directory.
- WebXR, `wss` and passkeys need a secure context. Headsets reach the dev machine over the
  lab LAN by IP, or as `localhost` over USB port forwarding (ADR 0004, 0012). The lab
  headsets are in developer mode and can trust a user-installed root CA, and the IWSDK
  template's HTTPS dev server already works from them over the LAN (checked by the user).
- Workspace packages are named `@moxia/<directory>`; Worker names are `moxia-<directory>`.

## Left to the builder

- Ports and how the root dev command runs the servers in parallel (`vp run`, pnpm
  `--parallel`, or similar).
- How the separate dev servers bind to each other: one Vite dev server for `api` with
  `room` and `agent` as auxiliary Workers, separate dev servers joined through Wrangler's
  dev registry, or another arrangement. It must keep one Worker per directory and the same
  bindings as production. If something does not work under `vp dev`, write down what and
  stop before working around it with a structural change.
- Local HTTPS for the service dev servers: reuse the IWSDK template's approach (its
  certificate) so one trusted root covers every origin; documented in the README.
- How `mr-web` learns the service URLs per environment (e.g. Vite env variables).
- `tsconfig` layout (a shared base suited to Vite and Workers, generated Workers types per
  service) and whether to keep TypeScript 7.0.2 as pinned. Decide whether generated type
  files are committed or generated in CI.
- Tests: `@cloudflare/vitest-pool-workers` if it works with the Vitest bundled in Vite+;
  otherwise plain Vitest for what can run outside workerd, with the gap noted. At least
  the wiring check gets a test.
- Wrangler config format (`wrangler.jsonc` preferred), `compatibility_date`, and
  `.gitignore` entries (`.wrangler/`, `.dev.vars*`).
- Order of the work and how it is split into commits.

## Done when

- `pnpm install` and the root dev command start `mr-web`, `api`, `auth`, `room` and `agent`.
- In the Quest browser on the lab LAN, `mr-web` shows every part of the wiring check as
  reachable, and enters an `immersive-ar` session as the template does.
- CI is green on the pull request.
- The skeleton is gone, and `AGENTS.md`, `README.md`, `docs/architecture.md`, ADR 0016
  (service hosts) and ADR 0017 (room ↔ agent bindings) match the new state.
