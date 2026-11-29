# 0019: Web apps with React, Tailwind CSS and shadcn/ui; mr-web stays on IWSDK's UI

- Status: Accepted; `mr-web`'s flat pages and `packages/ui` amended by 0022
- Date: 2026-11-28
- Builds on: 0005 (apps per experience), 0016 (apps are static files), 0018 (`account-web`)

## Context

moxia has two kinds of browser apps:

- **Immersive**: `mr-web` runs in a headset on IWSDK (ADR 0001). Its UI lives in the 3D
  scene: IWSDK's spatial UI (`@pmndrs/uikit`, authored as UIKitML) inside its ECS.
- **Flat pages** on a phone or computer: `account-web` (sign-in pages, ADR 0018) and the
  operator console (`apps/console`), which signs in by redirect to `account-web`.

The flat pages need forms, tables and dialogs, and they should look and behave the same in
both apps. Neither has been built yet, so their stack is open.

## Decision

- `account-web` and `console` are single-page apps built with Vite+ (ADR 0006):

  | Part       | Choice                                                    |
  | ---------- | --------------------------------------------------------- |
  | UI         | React 19 (`@vitejs/plugin-react`)                         |
  | Styling    | Tailwind CSS 4 (`@tailwindcss/vite`)                      |
  | Components | shadcn/ui, copied into each app                           |
  | Routing    | TanStack Router (typed routes, its Vite plugin)           |
  | Sign-in    | Better Auth's React client with the passkey client plugin |
  | Calls      | `hono/client` against `api`'s route types (console)       |

- shadcn/ui components are copied into each app's source, as shadcn intends. A shared
  `packages/ui` is made only when both apps exist and actually share components (ADR 0005).
- `mr-web` does not use React. Its UI stays IWSDK's spatial UI. Code that is not UI, such as
  the room client, is shared through `packages/` as before.

## Alternatives

| Alternative                                    | Why not                                                                                                    |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| React and Tailwind without a component library | Fewer dependencies, but the console's tables, forms and dialogs would be written from scratch              |
| Svelte or Solid                                | Lighter, but fewer ready-made components and less material for coding agents                               |
| Plain TypeScript for `account-web`             | Only a few pages, but two stacks for two flat apps, and no shared look with the console                    |
| React in `mr-web` (React Three Fiber)          | One UI library everywhere, but IWSDK's scene, editor and tools are built around its own ECS and spatial UI |

## Consequences

- Two UI stacks in the repository: React for flat pages, IWSDK's spatial UI for the headset.
  They share TypeScript, the protocol package and the toolchain.
- Oxlint's React rules are turned on for the two apps when the first one is created.
- Each app's styles and components can drift apart until `packages/ui` exists.
