# AGENTS.md

moxia: an MR app where co-located users wearing headsets (Meta Quest 3) each get a
personal AI agent, and the agents mediate and extend communication between them.
Built with Meta's Immersive Web SDK (IWSDK) on WebXR.

This repo is public (MIT). Never commit secrets, participant data, or unpublished research notes.

## Layout

- `apps/client/` — IWSDK app (Vite). Not created yet: generate with the official tool (see below).
- `apps/server/` — Node + Hono. Room sync and LLM calls (API keys live only here).
- `packages/shared/` — wire protocol types shared by client and server. Change here first.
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

## Creating apps/client

```sh
cd apps && pnpm create @iwsdk@latest client
```

Then set `"name": "@moxia/client"`, add `"@moxia/shared": "workspace:*"` and a
`"typecheck": "tsc --noEmit"` script, and run `pnpm install` from the root.
