# AGENTS.md

Moxia: an MR app where co-located users wearing headsets (Meta Quest 3) each get a
personal AI agent, and the agents mediate and extend communication between them.
Built with Meta's Immersive Web SDK (IWSDK) on WebXR.

This repo is public (MIT). Never commit secrets, participant data, or unpublished research notes.

## Scope

Moxia is developed as part of a master's research project. This repo is the software
side, and it should make sense to anyone without the research behind it: code, CI, dev
setup, feature specs (what to build and why, in product terms), ADRs (technical
decisions), and AI rules/skills for development.

The research side — research questions, hypotheses, experiment designs, results,
participant data, meeting notes, manuscripts — is kept separately and is not published
until the research is. So it is not copied, quoted or linked here. Experiment builds are
tagged `exp/NN-name`, and that tag name is how research records refer to a build.

- A feature that doubles as an experiment condition gets a normal spec here, written as a
  feature. Its experimental design stays out of this repo.
- Code that records logs belongs here; recorded data and its analysis do not.
- If a technical choice was made for research reasons, the ADR states the technical rationale.

## Layout

See `docs/architecture.md` (ADR 0003–0030). Every
part exists and is wired; features are being added.

- `apps/mr-web/` — co-located MR client. Static files only (ADR 0022): `src/pages/` are the
  React pages before mixed reality (sign-in, room list), `src/scene/` is the IWSDK scene,
  `src/room/` is the room connection and its state (shared space, heads, the shared item;
  no DOM, no IWSDK), and `src/session/` is the device sign-in flow and the stored token (no
  DOM). Its own `AGENTS.md` covers IWSDK.
- `apps/mr-web/src/html-panel/` — HTML drawn into the scene, display only (ADR 0027, 0030): no IWSDK, room or
  scene imports. Its own `AGENTS.md` covers the parts and the browser API.
- `apps/account-web/` — React sign-in pages on the auth host (`/invite/$token`: first passkey;
  `/device`: approve a headset's code).
- `apps/console/` — the operator console (spec 0012, ADR 0031): React, signs in by redirect with
  OAuth (PKCE) and calls auth's operator API on its own host.
- `services/auth/` — auth Worker: Better Auth with passkeys, invites, an OAuth server and
  operator roles, under `/api/` (and `console.moxia.dev/api/operator/*`).
- `services/api/` — entry Worker (Hono): `/health`, `/rooms/:roomId/connect`.
- `services/room/` — `Room` Durable Object.
- `services/agent/` — `UserAgent` Durable Object (Agents SDK).
- `packages/protocol/` — wire messages as Zod schemas; `./rpc` holds the contracts between
  services.
- `packages/ui/` — shadcn/ui components and the Tailwind theme for the React apps. Add a
  component by running the shadcn CLI in this package.
- `docs/architecture.md` — the parts of Moxia and the rules between them.
- `docs/specs/` — feature specs. One file per feature: `NNNN-kebab-name.md`, from `_template.md`.
- `docs/adr/` — technical decisions. One file per decision: `NNNN-kebab-name.md`.
- `docs/plans/` — designs and implementation plans for larger changes.

Do not create `apps/client`. App and package names follow ADR 0005 (no device or library
names).

## Commands

- `pnpm install`
- `pnpm dev` — every dev server: mr-web `:8081`, api `:8787` (with room and agent
  inside), auth `:8788`, account-web `:8789` (proxies `/api` to auth), console `:8790` (proxies `/api/operator` to auth). room's speech to text
  (spec 0005, ADR 0026) calls Deepgram even in development, with the key in
  `services/api/.dev.vars`; speaking in a room then costs a little.
- `pnpm test` / `pnpm check` (Worker types, then Oxfmt + Oxlint + type check) / `pnpm fix` /
  `pnpm build`
- `pnpm e2e` — end-to-end tests (`e2e/`, ADR 0025) against a running `pnpm dev`: two users
  with virtual passkeys sign in and use rooms. Chromium's fake microphone plays
  `e2e/fixtures/speech-ja.wav` (synthesized) for the speech test, which transcribes with the
  real Deepgram (a few seconds each run). In production the tests inject the XR emulator into
  their pages themselves (`installEmulator` in `e2e/src/xr.ts`), and the speech test reads the
  room log with `cf d1 query`, so it needs the Cloudflare login. `pnpm e2e:prod` runs them against production
  with the test accounts in `e2e/.state/production.json` (git-ignored; the only copy of their
  passkeys, so keep a copy in the password manager). Create those once by copying
  production's token and running `OPERATOR_TOKEN="$(pbpaste)" pnpm e2e:prod:setup; pbcopy <
  /dev/null`; a setup that fails part way resumes when run again, and if the state file is
  lost, `E2E_SUFFIX=2` sets up the next pair. Failures leave a trace in `e2e/test-results/`
  (`pnpm --filter @moxia/e2e exec playwright show-trace <file>`); a production trace holds a
  test account's session, so do not share it.
- `pnpm types` — regenerate each Worker's `.cloudflare/types/` from its
  `cloudflare.config.ts` (`cf workers types`). Git-ignored; `pnpm check`, dev and build
  regenerate them.
- `pnpm --filter @moxia/auth appoint --email <address>` — make an account with a passkey an
  operator (the first one on a fresh deployment); `pnpm --filter @moxia/auth console-client` —
  create or update the console's OAuth client row (idempotent; production may need a deploy
  afterwards, as the row is cached per isolate). Both read `OPERATOR_TOKEN` like `invite`.
- `pnpm --filter @moxia/auth db:generate` — after changing Better Auth's options
  (`services/auth/src/auth-options.ts`): writes the next SQL migration to
  `services/auth/migrations/`, or says they are up to date.
- `pnpm --filter @moxia/auth db:migrate:local` — apply auth's migrations to the local D1
  database; run it before the first `pnpm dev` and after pulling a new migration. auth also
  needs `BETTER_AUTH_SECRET` and `OPERATOR_TOKEN` in `services/auth/.dev.vars` (32+
  characters each, e.g. `openssl rand -base64 32`). api needs `TICKET_SECRET` (32+
  characters) in `services/api/.dev.vars`; it signs room tickets. room needs
  `DEEPGRAM_API_KEY` (a Deepgram API key) for speech, also in `services/api/.dev.vars`:
  room and agent run inside api's dev server, and it reads `.dev.vars` only from api's
  directory (a `services/room/.dev.vars` is ignored).
- `pnpm --filter @moxia/auth invite --email <address> --name <name> [--url <origin>]` — create
  the user if needed and print a single-use invite link for their first passkey. Reads
  `OPERATOR_TOKEN` from the environment, else `.dev.vars`; `--url` is the auth origin (default
  `https://localhost:8788`). Against production, copy the token from the password manager
  and run `OPERATOR_TOKEN="$(pbpaste)" pnpm --filter @moxia/auth invite … --url
  https://auth.moxia.dev; pbcopy < /dev/null`, so the token is never typed or shown. The
  production token is kept only in the operator's password manager; Cloudflare cannot show
  it again.
- `pnpm --filter @moxia/auth db:migrate:remote` — apply auth's migrations to the production
  D1 database. Run it before deploying code that needs a new migration.
- `pnpm --filter @moxia/room db:migrate:local` / `db:migrate:remote` — the same for room's
  database `moxia-room` (ADR 0024). Locally it writes to api's dev state, because room runs
  inside api's dev server; run it before the first `pnpm dev` and after pulling a new room
  migration. Merging deploys `room` and `api` (Workers Builds), so apply a remote migration
  before merging code that needs it.
- `pnpm --filter @moxia/agent db:migrate:local` / `db:migrate:remote` — the same for agent's
  database `moxia-agent` (ADR 0028), which only the `UserAgent` DO writes. agent also runs
  inside api's dev server, so the local one writes to api's dev state too; run it before the
  first `pnpm dev` and after pulling a new agent migration, and apply a remote one before
  merging code that needs it. agent's AI binding (its language model, ADR 0007) is remote
  even in development, so it needs the Cloudflare login; asking for a summary costs a little.
- Deploying by hand: `pnpm --filter <package> run deploy` (`pnpm deploy` is pnpm's own
  command). The login has several Cloudflare accounts; every Worker config sets the one that owns
  `moxia.dev` (ADR 0023) from `cloudflare-account.ts`, and `CLOUDFLARE_ACCOUNT_ID` overrides
  it (for example in a fork). On a fresh account: room with
  `cf deploy --mode bootstrap` (room and agent bind each other), agent, room again, then auth
  and api with `cf deploy --secrets-file <file>` (a new Worker's required secrets go in with
  its first deploy), then account-web, console and mr-web. For the console on a fresh account: apply auth's
  migration, deploy auth, run `console-client` and `appoint` against it, then build and deploy console from `main`
  and create its Workers Builds configuration. Change one secret later with
  `cf workers secrets update <NAME> --worker <worker> --type secret_text --text …`.
- Run Vite+ through pnpm (`pnpm …`, `pnpm exec vp`), not a global `vp`: an older global one
  bundles an older Vitest, and the Workers tests fail.

Run `pnpm check && pnpm test` before declaring work done.

## IWSDK tools for agents

mr-web was scaffolded with IWSDK's agent tooling: skills, rules and a code-review agent in
`apps/mr-web/.claude/`, and `apps/mr-web/AGENTS.md`. Claude Code loads them only when it is
started in `apps/mr-web`. From anywhere else, read the skill's `SKILL.md` before working in
its area (for example `iwsdk-grab`, `iwsdk-ui`, `iwsdk-debug`), and use the CLI, which has
the same tools as the MCP servers: `cd apps/mr-web && pnpm exec iwsdk <domain> <action>`
(`xr`, `browser`, `ui`, `ecs`, `scene`, `reference`).

- Once per clone, in `apps/mr-web`: `pnpm exec iwsdk adapter sync --tools claude` writes the
  git-ignored `.mcp.json` (absolute paths, so it is not committed; revert its reordering of
  `.claude/settings.json`), and `pnpm exec iwsdk reference warmup` builds the API search
  (`pnpm exec iwsdk reference search --input-json '{"query":"…"}'`).
- `pnpm dev` runs mr-web under `iwsdk dev`, with a managed browser that the `xr`, `browser`,
  `ui` and `ecs` commands drive. Sign in there once. The scene starts only in a room, and
  `?room=<id>` keeps the room across ordinary reloads, so after a code change the commands
  work again without picking the room (`iwsdk dev status` → `browserCommandReady`). A change
  to the asset or component manifest makes IWSDK reload to `/?__iwsdk_preview_reload=…`,
  which drops `?room=`; pick the room again (`browser snapshot`, then `browser interact`).
- The managed browser is one user. Checks with several users are end-to-end tests:
  `e2e/src/xr.ts` drives each page's emulator through IWER's remote control
  (`IWER_DEVICE.remote.dispatch`, as the CLI does). Setting `IWER_DEVICE.position` directly
  does not stick: the emulator's DevUI rewrites it every frame.
- The emulator renders in software, so two emulated sessions are heavy. Exit XR in the
  managed browser (`iwsdk xr exit`) before `pnpm e2e`; on a loaded machine the two-user test
  can still time out.

## Workflow

1. New feature → write or update a spec in `docs/specs/` first. Implement against its acceptance criteria.
2. A choice that is costly to reverse (library, protocol, runtime, hosting) → add an ADR.
3. Protocol change → edit `packages/protocol`, bump `PROTOCOL_VERSION` if breaking.
4. A new binding between services → add it to the `cloudflare.config.ts` files involved,
   its contract to `@moxia/protocol/rpc`, run `pnpm types`, and extend api's `/health` check
   if it should be visible there.

## Conventions

- TypeScript, ESM, Node 26 (`.node-version`; `engines` allows 24+). Toolchain: Vite+ (`vp`,
  ADR 0006). Imports are extensionless (bundler resolution), except a `cloudflare.config.ts`
  importing its entrypoint (`with { type: 'cf-worker' }`, `.ts` extension).
- Workspace packages export source (`./src/index.ts`); no build step for them.
- Cloudflare tooling is the `cf` CLI (ADR 0021). Each Worker has its own
  `cloudflare.config.ts`, `vite.config.ts` (dev/build, `@cloudflare/vite-plugin` 2) and
  `vitest.config.ts` (tests, `@cloudflare/vitest-plugin`). Do not add Wrangler config
  files; for the few commands `cf` lacks (`tail`) use `npx wrangler … --name <worker>`.
  Wrangler keeps its own login, which may not see the account that owns `moxia.dev`.
- Vars are set per mode in `cloudflare.config.ts`. Something that must only happen in
  development checks `env.ENVIRONMENT === 'development'`, which only `vp dev` (mode
  `development`) sets. Production is the default, also in tests.
- Secrets go to Cloudflare, never into the repo. Locally they come from `.dev.vars` or
  `.env`, which are git-ignored and only fill `bindings.secret()`.
- Experiment builds are tagged `exp/NN-name` (e.g. `exp/01-pilot`). Do not move or delete these tags.
