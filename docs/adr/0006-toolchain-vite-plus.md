# 0006: Toolchain: pnpm + Vite+

- Status: Accepted; Cloudflare Vite plugin 2.0 proposed by 0021
- Date: 2026-11-27

## Context

The skeleton uses pnpm, TypeScript and Biome. IWSDK apps are built with Vite, and the
Cloudflare Vite plugin runs Workers inside the Vite dev server. Vite+ (VoidZero, MIT, 1.x)
bundles Vite, Vitest, Oxlint and Oxfmt behind one CLI (`vp`), with a task runner.

## Decision

- Keep pnpm workspaces as the package manager.
- Use Vite+ for dev, build, test, lint and format (`vp check` = Oxfmt + Oxlint + type check).
- Drop Biome.

## Verification

Checked on 2026-11-27 with `vite-plus` 1.8.0 (Vite 8.3.8, Rolldown 1.2.19, Vitest 5.1.1,
Oxfmt 0.79.0), installed locally with `vite` aliased to
`@voidzero-dev/vite-plus-core@8.3.8001` in `pnpm-workspace.yaml`:

- An app from `@iwsdk/create` 1.1.0 (AR, TypeScript) builds with `vp build` and serves with
  `vp dev` over HTTPS on the LAN address. Through `iwsdk dev up`, the emulated Quest 3
  enters an `immersive-ar` session, and the runtime tools work (screenshot, browser logs,
  ECS queries).
- `@cloudflare/vite-plugin` 1.70.2 runs a Worker with a SQLite-backed Durable Object under
  `vp dev`: HTTP routing to one object per name, storage, and a hibernatable WebSocket.
  `vp build` emits the Worker and its `wrangler.json`. No peer warnings.
- `vp check` formats, lints with type-aware rules, and reports type errors in IWSDK code
  once `lint.options.typeAware` and `lint.options.typeCheck` are on.

Things to handle when `apps/mr-web` is created:

- `@iwsdk/vite-plugin-dev` 1.1.0 declares a `vite` peer of `^7.0.0`, so pnpm warns about the
  Vite 8 core. Everything above works despite the warning.
- The IWSDK template sets `optimizeDeps.esbuildOptions`, which Vite 8 ignores with a
  deprecation warning. Move it to `optimizeDeps.rolldownOptions` or drop it.
- The IWSDK dev plugin imports packages it does not declare (the scene editor runtime and
  its fonts). Under pnpm's strict layout the dev server fails to resolve them; this also
  happens with plain Vite 7, so it is not caused by Vite+. Hoisting fixes it
  (`shamefullyHoist: true` was used in the check); declaring the missing packages is the
  narrower fix.

## As set up (2026-11-27)

- `vite` is aliased and `vitest` pinned in `pnpm-workspace.yaml` overrides, as the Vite+
  docs describe. TypeScript 7.0.2 works with `vp check` and with `wrangler types` output.
- `mr-web` declares the packages the IWSDK dev plugin imports but does not declare
  (`@drawcall/uikitml`, `@iwsdk/scene-composition`, `three-viewport-gizmo`, and
  `@zappar/msdf-generator`, which `@pmndrs/uikit`'s pre-bundle needs). No hoisting. The
  template's esbuild options are dropped.
- Worker tests use `@cloudflare/vitest-plugin` (Vitest 5) in a `vitest.config.ts` per
  service, separate from the `@cloudflare/vite-plugin` dev config.

## Alternatives

- Keep Biome next to Vite and Vitest: works, but two tool families with overlapping
  config.
- Plain Vite for `mr-web` only: the fallback if a later IWSDK release breaks on Vite 8.

## Consequences

- Vite+ is young: remote caching and some monorepo features are not there yet.
- `pnpm check` / `pnpm fix` and CI switch to `vp` commands; `AGENTS.md` is updated with them.
- Re-check the IWSDK plugins on each IWSDK or Vite+ upgrade until IWSDK declares Vite 8
  support.
