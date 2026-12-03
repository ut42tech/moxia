# 0005: Monorepo layout: apps per experience, services per domain object

- Status: Accepted; `services/api` added by 0010; `services/auth` added by 0012 (Proposed); `apps/account-web` added by 0018
- Date: 2026-11-27

## Context

Moxia will have several clients over time: co-located MR now, and possibly remote VR, a
mix of both, a desktop web client, Unity and SwiftUI versions, and an operator console.
The backend has distinct domain objects (room, agent) that may later be used from outside
the MR app. See `docs/architecture.md`.

## Decision

- `apps/<experience>-<runtime>/`: one app per experience and runtime, e.g. `mr-web` (first),
  later `vr-web`, `mr-unity`, `mr-visionos`, `desktop-web`. An app does not switch between
  experiences; a new experience is a new app. Names do not use device or library names
  (`quest`, `iwsdk`), which change more often than the experience.
- `apps/console/`: the operator console, when it is needed.
- `services/<object>/`: one Cloudflare Worker per domain object, from the start: `room` and
  `agent`. Workers call each other through Service Bindings / cross-Worker Durable Object
  bindings. Local development runs all Workers together.
- `packages/`: code shared by more than one app or service. `protocol` exists from the
  start; other shared client code moves here when a second app needs it.
- The pnpm workspace covers `apps/*`, `services/*`, `packages/*`. Non-TypeScript apps
  (Unity, SwiftUI) may live under `apps/` outside the pnpm workspace.

## Alternatives

- One Worker hosting both Durable Objects, split by package only: less setup, but the
  boundary between room and agent is only a convention, and moving the agent out later
  touches deployment.
- One app with MR / VR modes: shares code without packages, but every experience carries
  the others' conditions and dependencies.

## Consequences

- Local development needs a multi-Worker setup from day one.
- Cross-service calls are network calls; they are designed as events and intents
  (architecture rule 2), not chatty synchronous calls.
- `apps/server` and `packages/shared` from the skeleton are replaced by `services/*` and
  `packages/protocol`.
