# 0022: mr-web's flat pages use React; shared UI in `packages/ui`

- Status: Accepted
- Date: 2026-11-29
- Amends: 0019 (React is used in `mr-web` for its flat pages; `packages/ui` is made now)
- Specs: 0003 (the headset's sign-in screen), 0002 (the room list)

## Context

ADR 0019 kept React out of `mr-web`, because its UI lives in the 3D scene. But `mr-web`
also has flat pages, which are shown in the headset browser before mixed reality: the
sign-in screen (spec 0003) and the room list (spec 0002, "a normal 2D page in the
browser"). These are forms, lists and buttons, like `account-web`'s pages, not spatial UI.

Two other layouts were considered. One puts the flat pages in a separate app, and the other
builds them in plain DOM inside `mr-web`.

## Decision

- `mr-web` stays one app. Signing in, picking a room and entering mixed reality are one
  experience on one runtime (ADR 0005). Inside the app, the work is split by
  responsibility:

  | Part           | Responsibility                                                                 | Built with                         |
  | -------------- | ------------------------------------------------------------------------------ | ---------------------------------- |
  | `src/pages/`   | flat pages before mixed reality (sign-in, the room list)                       | React, Tailwind CSS, `packages/ui` |
  | `src/scene/`   | the mixed-reality scene                                                        | IWSDK (ECS, spatial UI)            |
  | `src/session/` | the device sign-in flow and the session token, not UI                          | TypeScript, no DOM                 |
  | `src/main.tsx` | renders the pages, and starts the IWSDK `World` only when the scene is entered | React                              |

- The scene's UI stays IWSDK's spatial UI (`@pmndrs/uikit`). React does not render into the
  scene, and React Three Fiber is not used (as in ADR 0019).
- `packages/ui` holds the shadcn/ui components and the Tailwind theme. It is shared by
  `account-web` and `mr-web` and exports source, like every workspace package. New
  components are added there with the shadcn CLI. This replaces ADR 0019's "copied into each
  app" now that two apps share the same components.
- `mr-web` has no client-side router. It has few pages, and they follow the sign-in state,
  not the URL.

## Alternatives

| Alternative                                            | Why not                                                                                                                                                                                                         |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A separate app for the flat pages                      | The split would follow the UI library, not the experience. The session would have to cross to `mr-web`: either both apps share one host by path, or a hand-off code goes in the URL to be exchanged with `auth` |
| Plain DOM in `mr-web`, as ADR 0019 implied             | No new dependency, but a second way to write the same kinds of forms and lists that `account-web` writes in React, with no shared look                                                                          |
| React in `mr-web`, shadcn copied in (no `packages/ui`) | Fewer moving parts now, but the components and theme would be duplicated and drift apart                                                                                                                        |

## Consequences

- `mr-web` gains React, Tailwind CSS and `packages/ui`. Its tests use happy-dom with
  Testing Library, as `account-web`'s do.
- IWSDK's starter files move to `src/scene/`, and `iwsdk.config.json` points there.
- Mixed reality starts only when a flat page starts the scene. Until the room list
  (spec 0002) decides how the scene is left, the way back to the pages is to reload.
