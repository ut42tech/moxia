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

The target layout is in `docs/architecture.md` (ADR 0004–0015; 0003 and 0012 Proposed until verified): `apps/mr-web`
(IWSDK), `services/auth`, `services/api`, `services/room` and `services/agent` (Cloudflare Workers), `packages/protocol`
(Zod). It replaces the skeleton below when implementation starts. Do not create
`apps/client`.

Current skeleton:

- `apps/server/` — Node + Hono placeholder. To be replaced by `services/*`.
- `packages/shared/` — wire protocol types. To be replaced by `packages/protocol`.
- `docs/architecture.md` — the parts of moxia and the rules between them.
- `docs/specs/` — feature specs. One file per feature: `NNNN-kebab-name.md`, from `_template.md`.
- `docs/adr/` — technical decisions. One file per decision: `NNNN-kebab-name.md`.

## Commands

- `pnpm install`
- `pnpm dev` — run all apps
- `pnpm typecheck` / `pnpm check` (Biome lint + format) / `pnpm fix`

Run `pnpm typecheck && pnpm check` before declaring work done.

## Workflow

1. New feature → write or update a spec in `docs/specs/` first. Implement against its acceptance criteria.
2. A choice that is costly to reverse (library, protocol, runtime, hosting) → add an ADR.
3. Protocol change → edit `packages/shared`, bump `PROTOCOL_VERSION` if breaking.

## Conventions

- TypeScript, ESM, Node >= 22.18. Server runs `.ts` directly via Node type stripping:
  use `import type` for types and no enums/namespaces (`erasableSyntaxOnly`).
- Workspace packages export source (`./src/index.ts`); no build step for them.
- Experiment builds are tagged `exp/NN-name` (e.g. `exp/01-pilot`). Do not move or delete these tags.

## Creating apps/mr-web

```sh
cd apps && pnpm create @iwsdk@latest mr-web
```

Create `packages/protocol` first. Apply the Vite+ setup notes in ADR 0006. Then set `"name": "@moxia/mr-web"`, add it as a `workspace:*`
dependency and a `"typecheck": "tsc --noEmit"` script, and run `pnpm install` from the root.
