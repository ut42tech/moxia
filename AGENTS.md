# AGENTS.md

moxia: an MR app where co-located users wearing headsets (Meta Quest 3) each get a
personal AI agent, and the agents mediate and extend communication between them.
Built with Meta's Immersive Web SDK (IWSDK) on WebXR.

This repo is public (MIT). Never commit secrets, participant data, or unpublished research notes.

## Scope

moxia is developed as part of a master's research project. This repo is the software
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

See `docs/architecture.md` (ADR 0004–0021; 0003, 0012 and 0021 Proposed until verified). Every
part exists and is wired, but none has features yet.

- `apps/mr-web/` — co-located MR client (IWSDK). Static files only. Its own `AGENTS.md`
  covers IWSDK.
- `services/auth/` — auth Worker (Hono now, Better Auth with spec 0003).
- `services/api/` — entry Worker (Hono): `/health`, `/rooms/:roomId/connect`.
- `services/room/` — `Room` Durable Object.
- `services/agent/` — `UserAgent` Durable Object (Agents SDK).
- `packages/protocol/` — wire messages as Zod schemas; `./rpc` holds the contracts between
  services.
- `docs/architecture.md` — the parts of moxia and the rules between them.
- `docs/specs/` — feature specs. One file per feature: `NNNN-kebab-name.md`, from `_template.md`.
- `docs/adr/` — technical decisions. One file per decision: `NNNN-kebab-name.md`.
- `docs/plans/` — designs and implementation plans for larger changes.

Do not create `apps/client`. App and package names follow ADR 0005 (no device or library
names).

## Commands

- `pnpm install`
- `pnpm dev` — every dev server: mr-web `:8081`, api `:8787` (with room and agent
  inside), auth `:8788`. Copy `services/{api,auth}/.dev.vars.example` to `.dev.vars`
  first.
- `pnpm test` / `pnpm check` (Oxfmt + Oxlint + type check) / `pnpm fix` / `pnpm build`
- `pnpm types` — regenerate `worker-configuration.d.ts` after changing a `wrangler.jsonc`.
  The generated files are committed, and CI fails if they are stale.

Run `pnpm check && pnpm test` before declaring work done.

## Workflow

1. New feature → write or update a spec in `docs/specs/` first. Implement against its acceptance criteria.
2. A choice that is costly to reverse (library, protocol, runtime, hosting) → add an ADR.
3. Protocol change → edit `packages/protocol`, bump `PROTOCOL_VERSION` if breaking.
4. A new binding between services → add it to both `wrangler.jsonc` files involved, its
   contract to `@moxia/protocol/rpc`, run `pnpm types`, and extend api's `/health` check if
   it should be visible there.

## Conventions

- TypeScript, ESM, Node 26 (`.node-version`; `engines` allows 24+). Toolchain: Vite+ (`vp`,
  ADR 0006). Imports are extensionless (bundler resolution).
- Workspace packages export source (`./src/index.ts`); no build step for them.
- Each Worker has its own `wrangler.jsonc`, `vite.config.ts` (dev/build) and
  `vitest.config.ts` (tests, `@cloudflare/vitest-plugin`). Tests never read `.dev.vars`.
- Something that must only happen in development checks `env.ENVIRONMENT === 'development'`.
  Production is the default.
- Secrets go to Cloudflare, never into the repo. `.dev.vars` is git-ignored.
- Experiment builds are tagged `exp/NN-name` (e.g. `exp/01-pilot`). Do not move or delete these tags.
