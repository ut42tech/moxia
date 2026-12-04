# 0025: End-to-end tests with Playwright, locally and in production

- Status: Accepted
- Date: 2026-12-03

## Context

Unit tests cover each part, but every feature so far also needed a hand check: two browsers
or a headset and a PC, two accounts, and a list of things to click and read, repeated after
each deploy. Only a person could run it. Sign-in uses passkeys and the device flow
(ADR 0012, 0018), so a test needs two independent users, each with a passkey, crossing
origins (`auth.` for approval, `app.` for the client).

## Decision

- **Playwright Test** in its own workspace package, `e2e/` (`@moxia/e2e`). One test makes
  two browser contexts (two users with separate storage), each with a Chrome DevTools
  Protocol **virtual authenticator** that creates and uses passkeys without hardware.
- The tests drive the real pages and the real operator invite endpoint. No test-only code
  paths in apps or services; a page may gain an accessible name or a `data-testid`.
- Two targets, chosen by `E2E_TARGET`:
  - `local` (`pnpm e2e`): the dev servers from `pnpm dev`. Each run invites fresh users with
    the local `OPERATOR_TOKEN` and creates fresh rooms.
  - `production` (`pnpm e2e:prod`): two fixed test accounts (`e2e-a@moxia.dev`,
    `e2e-b@moxia.dev`) and two fixed rooms. `pnpm e2e:prod:setup` creates them once with the
    production `OPERATOR_TOKEN`; their passkeys (exported private keys and sign counts) and
    the room ids are kept in `e2e/.state/production.json`, git-ignored, and sign counts are
    written back after each run. A run creates no rooms in production.
- One worker, no retries, traces and screenshots kept on failure.
- Not in CI for now: the local target needs every dev server and local D1.

## Consequences

- An agent can check a feature end to end and after a deploy without a person; hand checks
  remain for what needs hardware (Shared Spaces, ADR 0003).
- Production holds two test users and two test rooms that every signed-in user can see.
- The state file is a credential: losing it means the next pair of test accounts
  (`e2e-a2@…`) is set up, because an account with a passkey cannot be invited again.

## Alternatives considered

- **Vitest browser mode**: one test runner, but tests run inside a page, which makes two
  users and the cross-origin device approval awkward.
- **Plain Playwright scripts**: slightly lighter, but traces, structure and reporting would
  be rebuilt by hand.
- **Local only**: safe, but misses what only production shows (hosts, secrets, builds),
  which is what the hand checks after each deploy were for.

## Update 2026-12-04: the XR emulator in production tests

A production build has no XR emulator, so the XR and speech tests used to run only locally,
and a production-only fault (speech stopping when Workers AI's free allocation ran out) went
unnoticed until someone spoke on a headset. Production tests now inject IWER themselves:
`installEmulator` adds `iwer`'s standalone build and installs an emulated Meta Quest 3 before
the page's scripts, with `forceInstall` because Chromium has a WebXR implementation of its
own. Nothing changes in the app. They use the fixed first test room instead of creating
rooms, and the speech test reads production's room log with `cf d1 query`. Shared Spaces
(`shared` is never granted by IWER) and Quest Browser's own behaviour still need a headset.
