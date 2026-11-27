# Monorepo Scaffold Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Node skeleton with the target layout (`apps/mr-web`, `services/{auth,api,room,agent}`, `packages/protocol`) on Vite+, every part empty but running and wired as the architecture says.

**Architecture:** Each Worker lives in its own directory with its own `wrangler.jsonc` and `vite.config.ts`, and runs on its own `vp dev` server. Separate dev servers find each other through Wrangler's dev registry, so bindings work as in production. `mr-web` and the public services (`api`, `auth`) are separate HTTPS origins; the app calls them cross-origin.

**Tech Stack:** pnpm 10 workspaces, Vite+ (`vp`), `@cloudflare/vite-plugin`, Wrangler, Hono, Agents SDK (`agents`), Zod 4, IWSDK 1.x, `vite-plugin-mkcert`, Cloudflare's Vitest integration.

**Spec:** `docs/plans/2026-11-27-monorepo-scaffold-design.md`. Read it first.

## Global Constraints

- Directories: `apps/mr-web`, `services/auth`, `services/api`, `services/room`, `services/agent`, `packages/protocol`. No `apps/client`, no `quest`/`iwsdk` in names.
- Package names `@moxia/<directory>`; Worker names `moxia-<directory>` (`moxia-api`, `moxia-auth`, `moxia-room`, `moxia-agent`, `moxia-mr-web`).
- Production hosts: `moxia.ut42tech.com` (mr-web, static assets only), `moxia-api.ut42tech.com`, `moxia-auth.ut42tech.com`. `room` and `agent` have no public host (`workers_dev: false`, no routes).
- Dev ports (fixed, `strictPort: true`): mr-web keeps the IWSDK template's port; api `8787`, auth `8788`, room `8789`, agent `8790`.
- `.node-version` = `26`; root `engines.node` = `>=24`.
- Wrangler config is `wrangler.jsonc`; one shared `compatibility_date` value across services (today's date at implementation time) with `nodejs_compat`.
- CORS: `api` and `auth` allow the origins in `ALLOWED_ORIGINS` (comma-separated exact origins), without credentials. WebSocket upgrades: a present `Origin` that is not allowed gets `403`; a missing `Origin` is allowed (non-browser clients send none; the ticket in spec 0003 covers them).
- `ENVIRONMENT` var: `"production"` in `wrangler.jsonc`, `"development"` in `.dev.vars`. Anything dev-only checks `env.ENVIRONMENT === 'development'`, so a missing `.dev.vars` falls back to production behaviour.
- Workspace packages export source (`"exports": { ".": "./src/index.ts" }`), no build step.
- No package dependency between services. Cross-service RPC types live in `packages/protocol` (`./rpc` export, types only).
- No D1, R2, Vectorize, Workflows, AI Gateway bindings, no Better Auth, no deploy.
- If a structural piece does not work under `vp dev` (dev registry, the room ↔ agent binding cycle, Vitest integration), stop, write down what failed, and ask before changing the structure.
- Repo is public: `.dev.vars*` (except `.dev.vars.example`) and `.wrangler/` are ignored.

## Review Focus

1. **A browser page on an unlisted origin opens a room WebSocket.** Expect `403` before the upgrade reaches the Room DO. Test in Task 5.
2. **`.dev.vars` missing, or the production build.** `/health` must not wake any Durable Object or call `auth`. Test in Task 5 (production env answers only `{ service: 'api', ok: true }`).
3. **A client sends garbage or a `hello` with another protocol version.** The room closes the socket with `1008`. It must not throw or answer `welcome`. Test in Task 4.
4. **Room id with odd characters or extreme length in the URL.** Expect `400`, and never `idFromName` on it. Test in Task 5.
5. **The headset opens mr-web by LAN IP, not `localhost`.** Service URLs must follow the page's hostname, and the CORS allow-list must contain that origin. Unit test in Task 6, and the `.dev.vars.example` comment says to add the LAN origin.

---

### Task 1: Root toolchain on Vite+, skeleton removed

**Files:**

- Delete: `apps/server/`, `packages/shared/`, `biome.json`
- Create: `vite.config.ts`, `.node-version`
- Modify: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.gitignore`, `.github/workflows/ci.yml`, `pnpm-lock.yaml`

**Interfaces:**

- Produces: root scripts `dev` (`vp run -r --parallel dev`), `build` (`vp run -r build`), `test` (`vp run -r test`), `check` (`vp check`), `fix` (`vp check --fix`, or the closest Vite+ equivalent), `types` (`vp run -r types`). Every later package defines `dev`/`build`/`test`/`types` scripts as it needs them.
- Produces: `tsconfig.base.json` with `module: "esnext"`, `moduleResolution: "bundler"`, `target`/`lib` `es2024`, `strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`, `noEmit`, `skipLibCheck`. It drops `erasableSyntaxOnly` and `allowImportingTsExtensions`, which only existed for Node type stripping.

- [ ] **Step 1:** Delete the skeleton. Add `services/*` to `pnpm-workspace.yaml`. Apply the ADR 0006 alias (`vite` → `@voidzero-dev/vite-plus-core`, current version) in the same file.
- [ ] **Step 2:** Install `vite-plus` at the root and remove `@biomejs/biome`. On TypeScript: keep `typescript@7.0.2` only if `vp check` type-checks with it and `wrangler types` output compiles. Otherwise pin the newest version that does, and note it in ADR 0006 (Task 7).
- [ ] **Step 3:** Write the root `vite.config.ts`:
  - `fmt`: single quotes, semicolons, keeping the old Biome style.
  - `lint`: `plugins: ['typescript']`, `options: { typeAware: true, typeCheck: true }`.
  - Ignore `docs/diagrams/**` and generated `worker-configuration.d.ts`.
- [ ] **Step 4:** `.gitignore` gets `.wrangler/`, `.dev.vars*`, `!.dev.vars.example`, and `.vite-plugin-mkcert/` if the plugin writes into the repo.
- [ ] **Step 5:** CI workflow:
  - Use `voidzero-dev/setup-vp` (pinned to a release), reading `.node-version`, with `cache: true`.
  - Steps: `vp run -r types` then `git diff --exit-code` (generated types are committed), then `vp check`, `vp run -r test`, `vp run -r build`.
- [ ] **Step 6:** Run `pnpm install && pnpm check`. Expected: exits 0 on the now-empty workspace (only `docs/` and configs). The type check may report "no files", which is fine.
- [ ] **Step 7:** Commit `chore: replace the Node skeleton with a Vite+ workspace`.

### Task 2: `packages/protocol`

**Files:**

- Create: `packages/protocol/package.json`, `tsconfig.json`, `vite.config.ts` (test only), `src/index.ts`, `src/messages.ts`, `src/rpc.ts`, `src/messages.test.ts`

**Interfaces:**

- Produces (`@moxia/protocol`):
  - `PROTOCOL_VERSION = 1`
  - `ClientMessage = z.infer<typeof clientMessage>`, where `clientMessage` is a discriminated union on `type` with one member, `{ type: 'hello', protocol: 1 }`
  - `ServerMessage`, with one member `{ type: 'welcome', protocol: 1, roomId: string }`
  - `parseClientMessage(data: string): ClientMessage | null`, which returns null on bad JSON or a schema miss and never throws
  - `encodeServerMessage(msg: ServerMessage): string`
- Produces (`@moxia/protocol/rpc`, types only):
  - `interface RoomRpc { pong(): Promise<'pong'>; checkWiring(selfName: string): Promise<RoomWiring> }`
  - `type RoomWiring = { room: true; agent: boolean; roundTrip: boolean }`
  - `interface AgentRpc { ping(): Promise<'pong'>; pingRoom(roomName: string): Promise<'pong'> }`
- Header comment: bump `PROTOCOL_VERSION` on breaking changes. `rpc.ts` holds contracts between services, not wire messages.

- [ ] **Step 1:** Write the failing tests in `src/messages.test.ts`:
  - `parseClientMessage('{"type":"hello","protocol":1}')` equals `{ type: 'hello', protocol: 1 }`
  - returns `null` for `'not json'`, `'{"type":"hello","protocol":2}'`, `'{"type":"nope"}'`, `'[]'` and `''`
  - `encodeServerMessage({ type: 'welcome', protocol: 1, roomId: 'r1' })` round-trips through `JSON.parse`
- [ ] **Step 2:** Run `pnpm --filter @moxia/protocol test`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement with `zod` 4. `protocol` is `z.literal(PROTOCOL_VERSION)`.
- [ ] **Step 4:** Run the tests again. Expected: PASS. Then run `pnpm check`. Expected: exits 0.
- [ ] **Step 5:** Commit `feat(protocol): hello/welcome handshake and service RPC contracts`.

### Task 3: `services/auth` (empty Worker, CORS, HTTPS dev)

This is the first Worker. It also settles the Worker test setup, which later tasks reuse.

**Files:**

- Create: `services/auth/package.json`, `wrangler.jsonc`, `vite.config.ts`, `tsconfig.json`, `.dev.vars.example`, `worker-configuration.d.ts` (generated), `src/index.ts`, `src/index.test.ts`

**Interfaces:**

- Produces: `GET /health` → `200 { service: 'auth', ok: true }`. Any other path → `404`. CORS via Hono `cors()` with `origin` checked against `ALLOWED_ORIGINS`.
- Produces for `api`: Worker `moxia-auth`, called over a service binding at `GET /health`.
- `wrangler.jsonc`:
  - `name: "moxia-auth"`, `main: "src/index.ts"`
  - `routes: [{ pattern: "moxia-auth.ut42tech.com", custom_domain: true }]`
  - `vars: { ENVIRONMENT: "production", ALLOWED_ORIGINS: "https://moxia.ut42tech.com" }`
- `vite.config.ts`: `cloudflare()` and `mkcert()` plugins, `server: { host: true, port: 8788, strictPort: true }`.
- Scripts:
  - `dev`: `vp dev`
  - `build`: `vp build`
  - `types`: `wrangler types`
  - `test`: `vp test`
  - `deploy`: `wrangler deploy`, using the plugin's build output. Not run in this plan.

- [ ] **Step 1:** Set up Cloudflare's Vitest integration (`@cloudflare/vitest-plugin` `cloudflareTest({ wrangler: { configPath: './wrangler.jsonc' } })`, or `@cloudflare/vitest-pool-workers`, whichever the current docs name) with the Vitest bundled in Vite+.
  - If it cannot run with that Vitest, stop and report.
  - The fallback, used only with the user's OK: test the Hono app with plain `vp test` through `app.request()` with a fake `env`, and note the gap in ADR 0006.
- [ ] **Step 2:** Write the failing tests:
  - `GET /health` → 200, `{ service: 'auth', ok: true }`
  - `OPTIONS /health` with `Origin: https://moxia.ut42tech.com` → `access-control-allow-origin` equals that origin
  - the same with `Origin: https://evil.example` → no `access-control-allow-origin` header
  - `GET /nope` → 404
- [ ] **Step 3:** Run `pnpm --filter @moxia/auth test`. Expected: FAIL.
- [ ] **Step 4:** Implement `src/index.ts`: a Hono app with `Bindings: Env` from `wrangler types`. Add a small `allowedOrigins(env): string[]`, which splits on commas and trims.
- [ ] **Step 5:** Run the tests. Expected: PASS. Then run `pnpm check`.
- [ ] **Step 6:** Add `.dev.vars.example` with `ENVIRONMENT=development` and `ALLOWED_ORIGINS=https://localhost:<mr-web port>,https://<LAN IP>:<mr-web port>`. Comment it: copy to `.dev.vars` and put in this machine's LAN IP.
- [ ] **Step 7:** Run `pnpm --filter @moxia/auth dev` and `curl -k https://localhost:8788/health`. Expected: the JSON above.
- [ ] **Step 8:** Commit `feat(auth): empty auth Worker with CORS and HTTPS dev server`.

### Task 4: `services/room` and `services/agent` (Durable Objects, bound both ways)

**Files:**

- Create in `services/room/` and `services/agent/` alike: `package.json`, `wrangler.jsonc`, `vite.config.ts`, `tsconfig.json`, `worker-configuration.d.ts`, `src/index.ts`
- Create: `services/room/src/room.ts`, `services/room/src/room.test.ts`, `services/agent/src/user-agent.ts`

**Interfaces:**

- Consumes: `parseClientMessage`, `encodeServerMessage`, `PROTOCOL_VERSION`, `RoomRpc`, `AgentRpc`, `RoomWiring` (Task 2).
- Produces in `room`:
  - `export class Room extends DurableObject<Env> implements RoomRpc`.
  - `fetch(request)` accepts a WebSocket upgrade with the hibernation API (`ctx.acceptWebSocket`) and answers anything else with `426`.
  - `webSocketMessage(ws, data)`: on `hello`, sends `welcome` with `roomId` = the name the object was addressed by (passed by `api` in the `x-room-id` header and stored on accept). On anything else, `ws.close(1008, 'invalid message')`.
  - `pong()` returns `'pong'`.
  - `checkWiring(selfName)` calls `AGENT.getByName('wiring').pingRoom(selfName)` (the caller passes the name it addressed the room by) and reports `{ room: true, agent, roundTrip }`. A failure sets the flag to `false` and does not throw.
- Produces in `agent`:
  - `export class UserAgent extends Agent<Env> implements AgentRpc` (Agents SDK).
  - `ping()` returns `'pong'`.
  - `pingRoom(name)` returns `ROOM.getByName(name).pong()`.
- The Worker default export in both answers `404`. There is no public route.
- `wrangler.jsonc`:
  - room: `name: "moxia-room"`, `durable_objects.bindings: [{ name: "ROOM", class_name: "Room" }, { name: "AGENT", class_name: "UserAgent", script_name: "moxia-agent" }]`, `migrations: [{ tag: "v1", new_sqlite_classes: ["Room"] }]`, `workers_dev: false`
  - agent: mirror it with `AGENT` (own class `UserAgent`) and `ROOM` (`script_name: "moxia-room"`), with its own `v1` migration
- Stubs are typed through one helper per call site, e.g. `ROOM.getByName(name) as unknown as RoomRpc`, kept in a tiny `src/stubs.ts` in each service. This is the one place the RPC contract meets the untyped cross-script binding.
- Dev servers: room `8789`, agent `8790`, `host: false` (not reached from headsets), no mkcert.

- [ ] **Step 1:** Write the failing tests in `room.test.ts` (the Task 3 test setup, configured for room):
  - Open a WebSocket to a `Room` (via `ROOM.getByName('r1')` with `x-room-id: r1`).
  - Send `{"type":"hello","protocol":1}` → receive `{"type":"welcome","protocol":1,"roomId":"r1"}`.
  - Send `{"type":"hello","protocol":2}` → socket closes with code `1008`.
  - Send `not json` → socket closes with `1008`.
  - A non-upgrade `GET` → `426`.
- [ ] **Step 2:** Run `pnpm --filter @moxia/room test`. Expected: FAIL.
- [ ] **Step 3:** Implement `Room`, then `UserAgent` and both `wrangler.jsonc` files. Run `wrangler types` in both.
- [ ] **Step 4:** Run the room tests. Expected: PASS. (The round trip is tested in Task 5, where all Workers run together.)
- [ ] **Step 5:** Start both dev servers in separate terminals. Confirm each starts and that neither reports an unresolved binding to the other once both are up. If the dev registry does not connect them, stop and report (Global Constraints).
- [ ] **Step 6:** Run `pnpm check`. Commit `feat(room,agent): Room and UserAgent Durable Objects bound to each other`.

### Task 5: `services/api` (health, room WebSocket route, CORS)

**Files:**

- Create: `services/api/package.json`, `wrangler.jsonc`, `vite.config.ts`, `tsconfig.json`, `.dev.vars.example`, `worker-configuration.d.ts`, `src/index.ts`, `src/health.ts`, `src/rooms.ts`, `src/origins.ts`, `src/stubs.ts`, `src/index.test.ts`

**Interfaces:**

- Consumes: `RoomRpc`, `AgentRpc`, `RoomWiring` (Task 2); Workers `moxia-auth`, `moxia-room`, `moxia-agent` (Tasks 3–4).
- Produces `GET /health`:
  - production → `200 { service: 'api', ok: true }`
  - development → `200 { service: 'api', ok: true, auth: boolean, room: boolean, agent: boolean, roundTrip: boolean }`
  - `auth` comes from `AUTH.fetch('https://auth/health')`. `room`, `agent` and `roundTrip` come from `ROOM.getByName('wiring').checkWiring('wiring')`, plus `AGENT.getByName('wiring').ping()` for the direct api → agent binding. A failed part is `false`, never a 500.
- Produces `GET /rooms/:roomId/connect`:
  - `roomId` must match `^[A-Za-z0-9_-]{1,64}$`, else `400`
  - no `Upgrade: websocket` → `426`
  - `Origin` present and not allowed → `403`
  - otherwise forward the request to `ROOM.getByName(roomId)` with header `x-room-id: roomId`
- CORS: Hono `cors()` on HTTP routes, same allow-list helper as auth (in `src/origins.ts`; duplicated on purpose, no shared package).
- `wrangler.jsonc`:
  - `name: "moxia-api"`, `routes: [{ pattern: "moxia-api.ut42tech.com", custom_domain: true }]`
  - `services: [{ binding: "AUTH", service: "moxia-auth" }]`
  - `durable_objects.bindings`: `ROOM` → `script_name: "moxia-room"`, `AGENT` → `script_name: "moxia-agent"`
  - `vars` as in auth
- Dev server: `8787`, `host: true`, mkcert.

- [ ] **Step 1:** Write the failing tests. The test setup runs `moxia-auth`, `moxia-room` and `moxia-agent` as auxiliary Workers from their `wrangler.jsonc`.
  - production env: `GET /health` → exactly `{ service: 'api', ok: true }`
  - development env: `GET /health` → all of `auth`, `room`, `agent`, `roundTrip` are `true`
  - `GET /rooms/bad%20id/connect` with upgrade → 400; a 65-character id → 400
  - `GET /rooms/r1/connect` without upgrade → 426
  - upgrade with `Origin: https://evil.example` → 403
  - upgrade with an allowed origin, then `hello` → `welcome` with `roomId: 'r1'`
  - upgrade with no `Origin` header → accepted (101)
- [ ] **Step 2:** Run `pnpm --filter @moxia/api test`. Expected: FAIL.
- [ ] **Step 3:** Implement `src/health.ts`, `src/rooms.ts`, `src/origins.ts` and `src/stubs.ts`, and mount them in `src/index.ts` (Hono, `Bindings: Env`).
- [ ] **Step 4:** Run the tests. Expected: PASS. Then run `pnpm check`.
- [ ] **Step 5:** Run `pnpm dev`, which starts auth, room, agent and api. Then run `curl -k https://localhost:8787/health`. Expected: development JSON, all `true`.
- [ ] **Step 6:** Commit `feat(api): health check and room WebSocket route over bindings`.

### Task 6: `apps/mr-web` from the IWSDK template, with a throwaway wiring view

**Files:**

- Create: `apps/mr-web/` from `pnpm create @iwsdk@latest mr-web` (AR, TypeScript), then modify `package.json`, `vite.config.ts`, `wrangler.jsonc` (static assets only)
- Create: `apps/mr-web/src/service-urls.ts`, `src/service-urls.test.ts`, `src/wiring-view.ts`

**Interfaces:**

- Consumes: `/health` on api and auth, `/rooms/:roomId/connect` (Tasks 3, 5), `PROTOCOL_VERSION` and the message types (Task 2).
- Produces `serviceUrls(location: { protocol: string; hostname: string }, env: { VITE_API_URL?: string; VITE_AUTH_URL?: string }): { api: string; auth: string }`:
  - uses the env values when set (production: `https://moxia-api.ut42tech.com`, `https://moxia-auth.ut42tech.com` in `.env.production`)
  - otherwise `https://<hostname>:8787` and `https://<hostname>:8788`
- `wiring-view.ts`: on load, shows three lines in a DOM overlay:
  - api `/health` (including the dev fields)
  - auth `/health` (cross-origin)
  - WebSocket `hello` → `welcome` on room `wiring`

  The header comment says it is replaced by spec 0001's UI. No test beyond the manual check.

- `package.json`: `"name": "@moxia/mr-web"`, depends on `@moxia/protocol` (`workspace:*`), scripts `dev`/`build`/`test` with `vp`. Drop the template's own lint/format tooling if any.
- `wrangler.jsonc`: `name: "moxia-mr-web"`, `assets: { directory: "./dist" }` (no `main`), `routes: [{ pattern: "moxia.ut42tech.com", custom_domain: true }]`.

- [ ] **Step 1:** Generate the template. Apply the ADR 0006 notes:
  - accept the `vite` peer warning
  - move `optimizeDeps.esbuildOptions` to `rolldownOptions`, or drop it
  - declare the packages the IWSDK dev plugin imports but does not declare in `mr-web`'s `devDependencies`, instead of hoisting. Find them from the dev server's resolve errors.
- [ ] **Step 2:** Write the failing tests in `service-urls.test.ts`:
  - `{ hostname: '192.168.1.20' }`, no env → `{ api: 'https://192.168.1.20:8787', auth: 'https://192.168.1.20:8788' }`
  - `{ hostname: 'localhost' }` → `https://localhost:8787` / `:8788`
  - with both env values → those values exactly
- [ ] **Step 3:** Run `pnpm --filter @moxia/mr-web test`. Expected: FAIL. Implement `serviceUrls`. Run again. Expected: PASS.
- [ ] **Step 4:** Add `wiring-view.ts` and call it from the template's entry.
- [ ] **Step 5:** Run `pnpm check` and `pnpm --filter @moxia/mr-web build`. Expected: both exit 0.
- [ ] **Step 6:** Run `pnpm dev` and open mr-web on the desktop. Expected: all three lines green, and the template's AR scene still loads in the IWSDK emulator.
- [ ] **Step 7:** Commit `feat(mr-web): IWSDK app with a throwaway wiring view`.

### Task 7: Docs, ADRs, CI green

**Files:**

- Create: `docs/adr/0016-service-hosts.md`, `docs/adr/0017-room-agent-bindings.md`
- Modify:
  - `docs/adr/0004-backend-on-cloudflare.md` (Status line: local dev section amended by 0016)
  - `docs/adr/0006-toolchain-vite-plus.md` (only if Tasks 1/3 hit a TypeScript or test-setup deviation)
  - `docs/adr/0011-ci-cd.md` (Status: CI set up)
  - `docs/architecture.md`
  - `AGENTS.md`
  - `README.md`

**Interfaces:** none (docs).

- [ ] **Step 1: ADR 0016** "Each service on its own host; apps are static assets". Copy the decision, the alternatives table and the consequences from the design's "Each service on its own host" section. Include the dev layout as built: one `vp dev` per Worker, the dev registry, ports, and one mkcert root for all origins.
- [ ] **Step 2: ADR 0017** "Room and agent call each other through Durable Object bindings". Copy from the design's section. Add what Task 4 found about the cycle in dev. Note that first deploy order is unverified: deploy one Worker before the other when this is first deployed.
- [ ] **Step 3: `docs/architecture.md`**:
  - Status: the skeleton is replaced, the services are empty.
  - Data flow: name the three hosts.
  - Layout: `protocol`'s `rpc` export.
  - Delete "Migration from the skeleton".
  - Add ADR 0016/0017 to the list.
- [ ] **Step 4: `AGENTS.md`**:
  - Remove "Current skeleton", the Node type-stripping convention, `packages/shared`, `tsc --noEmit` and the "Creating apps/mr-web" section.
  - Add `pnpm dev`, `pnpm test`, `pnpm check`, `pnpm fix`, and `pnpm types` after binding changes.
  - "Run `pnpm check && pnpm test` before declaring work done".
  - Protocol changes go to `packages/protocol`.
- [ ] **Step 5: `README.md`**: one-time setup: `mkcert -install` (or the plugin's CA), installing the root CA on the headset, copying `.dev.vars.example` to `.dev.vars` with the LAN IP, then `pnpm dev`, then opening `https://<LAN IP>:<port>` on the headset.
- [ ] **Step 6:** Run `pnpm types && git diff --exit-code && pnpm check && pnpm test && pnpm build`. Expected: all exit 0.
- [ ] **Step 7:** Commit `docs: record service hosts and room-agent bindings; update guides`.
- [ ] **Step 8 (user, on a headset):** On the lab LAN, open mr-web in the Quest browser. Expected: three green lines, and the template enters `immersive-ar`. Push the branch and open the PR only when the user asks. CI must be green.
