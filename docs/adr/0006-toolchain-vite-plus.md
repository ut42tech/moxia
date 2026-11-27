# 0006: Toolchain: pnpm + Vite+

- Status: Proposed
- Date: 2026-11-27

## Context

The skeleton uses pnpm, TypeScript and Biome. IWSDK apps are built with Vite, and the
Cloudflare Vite plugin runs Workers inside the Vite dev server. Vite+ (VoidZero, MIT, 1.x)
bundles Vite, Vitest, Oxlint and Oxfmt behind one CLI (`vp`), with a task runner.

## Decision

- Keep pnpm workspaces as the package manager.
- Use Vite+ for dev, build, test, lint and format (`vp check` = Oxfmt + Oxlint + type check).
- Drop Biome.

## Alternatives

- Keep Biome next to Vite and Vitest: works, but two tool families with overlapping
  config.

## Consequences

- Before adopting, confirm IWSDK's Vite plugins run on the Vite version bundled with Vite+
  (Rolldown-based). If they do not, keep plain Vite for `mr-web` until they do.
- Vite+ is young: remote caching and some monorepo features are not there yet.
- `pnpm check` / `pnpm fix` and CI switch to `vp` commands; `AGENTS.md` is updated with them.
