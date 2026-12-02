# Sign-in (spec 0003): design

- Date: 2026-11-28
- Status: Draft (design, before the implementation plans)
- Related: spec 0003, ADR 0010, 0012, 0016, 0018, 0019, `docs/architecture.md`

## Intent

Every part of moxia exists and is wired, but nothing has features. Features are built in
dependency order: sign-in (spec 0003), then rooms (spec 0002), then the shared space
(spec 0001), because a room needs a signed-in user and the shared space needs a room.

This design turns spec 0003 into five steps. Each step is one pull request that leaves
`main` working, and each is checked by hand in a desktop browser before it is merged.
Headsets and phones are used together in the last step, which is also when ADR 0012 is
accepted.

ADR 0012 and 0018 already decide the library, the hosts, the flows and who owns which data.
This document only adds what they leave open, and the order of the work.

## Goals

- All acceptance criteria of spec 0003 are met at the end of step 5.
- ADR 0012's "To verify" list is done and the ADR is Accepted; ADR 0018's routing and dev
  proxy items are checked.
- Every step ends with `pnpm check && pnpm test` passing and a short manual check that the
  step's pull request describes.

## Non-goals

- The console, the `oauthProvider` plugin and `account-web`'s `/sign-in` and `/passkeys`
  pages (ADR 0018: built with the console).
- The room list and room creation (spec 0002). Step 4 protects the existing WebSocket
  route; it does not add room features.
- A `users` table in `api`'s D1 (ADR 0012). Nothing reads a profile yet; it is added by
  the first feature that does (spec 0002 or 0004).
- Signing in with a passkey in the headset browser.
- Preview deployments.

## Anti-goals

- Any path that creates an account or signs in without a passkey or an invite: email and
  password, a dev-only bypass that also exists in production, an unauthenticated room.
- A session token in a URL or a log.
- Another service reading or writing Better Auth's tables.
- Cloudflare resources (D1 databases, secrets, DNS records, routes) created before step 5.

## Approaches considered

### Order of the work

| Approach                                                                              | Why / why not                                                                                                                     |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **Dependency order: 0003, then 0002, then 0001 (chosen)**                             | Each feature is built on the real thing it depends on. Nothing temporary has to be removed later.                                 |
| The easiest part first (presence and a shared object from 0001, with a fixed room id) | Something visible sooner, but it needs a temporary way into a room without a user or a room list, which has to be replaced later. |
| Build for a demo date                                                                 | Rejected: the scope would be set by the date, not by the specs.                                                                   |

### How the auth schema reaches D1 (step 1)

| Approach                                                                                           | Why / why not                                                                                                                                      |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| **SQL migrations generated from Better Auth, committed, applied with `cf d1 migrations` (chosen)** | Schema changes are reviewed in pull requests and applied the same way locally, in tests and in production. A test catches drift.                   |
| A guarded migration endpoint that runs Better Auth's migrations at runtime                         | No generated files, but schema changes are not reviewed, and the only service that handles credentials gets an endpoint that changes its database. |
| Drizzle ORM schema and drizzle-kit                                                                 | A second schema tool and dependency for one Worker's tables. Not needed (YAGNI).                                                                   |

## Decisions in this design

Items marked _(my call)_ were decided while writing this design and can be changed in
review.

### Accounts are identified by their email address

- Better Auth's `user` table requires `email`, and it is unique (checked in
  `@better-auth/core` 1.7.28). This answers ADR 0012's first "To verify" item.
- Decided in review: an account carries the person's real email address as its identifier.
  Invites are made per address, so one address is one account; an alias (`name+lab@…`)
  makes another. Google sign-in, if it is added later, links to the account with the same
  address. An alias account cannot be linked that way, because Google returns the base
  address.
- The address is not a credential. Sign-in stays passkey only: passkeys are discoverable,
  so nobody types the address. No password is stored and no email is sent.
- The operator enters the address, and nothing checks that it is real, so `emailVerified`
  stays false _(my call)_. Whether linking a Google account needs it is decided with Google
  sign-in.
- The address stays inside `auth` _(my call)_. `api`, `room` and `agent` get a user's id
  and display name only, and the room log refers to users by id.
- The user is created by the invite endpoint (step 2), because the passkey plugin's
  `resolveUser` does not create users: it only names the existing user the new passkey
  belongs to (checked in `@better-auth/passkey` 1.7.28).

### Invites _(my call, built in step 2)_

- An `invite` table in `auth`'s D1, written only by `auth`: id, the user it belongs to, a
  hash of the token, expiry, when it was used, when it was created. Its migration is
  written by hand next to the generated ones.
- `POST /api/operator/invites` with an email address and a display name creates the user
  and an invite in one batch, and returns the link `https://<auth host>/invite/<token>`.
  For an address whose user has no passkey yet, it replaces that user's open invite with a
  new one; for a user who already has a passkey, it refuses. It requires an
  operator token (`OPERATOR_TOKEN`, a secret) as a bearer token. The operator command is a
  package script in `services/auth` that calls it. Until the console exists, this is the
  only way to create an account.
- Only the token's hash is stored. An invite expires after 7 days.
- The endpoint trims and lowercases the address before it looks up or creates the user.
  It writes through Better Auth's internal adapter, not the sign-up route, so nothing else
  normalizes it, and `Foo@…` and `foo@…` must not become two accounts.
- Registration uses `registration.requireSession: false`. The invite token travels in the
  plugin's `context` parameter. `resolveUser` accepts it only if it is valid, unused and
  not expired, and returns that invite's user. `afterVerification` marks the invite used.
  An invite whose user already has a passkey is refused.

### Better Auth configuration (step 1)

- Plugins from the start: `passkey`, `deviceAuthorization`, `bearer`. The schema is then
  generated once for everything spec 0003 needs.
- `emailAndPassword` disabled, no social providers, telemetry off.
- Base path `/api/auth` (ADR 0018). Base URL, passkey `rpID` and `origin`, and
  `trustedOrigins` are set explicitly per mode in `cloudflare.config.ts` and never left to
  defaults (the `rpID` default is `localhost`):

  | Setting         | Production                                  | Development                                                                      |
  | --------------- | ------------------------------------------- | -------------------------------------------------------------------------------- |
  | base URL        | `https://moxia-auth.ut42tech.com`           | `https://localhost:8789` (account-web's dev server, which proxies `/api`)        |
  | `rpID`          | `moxia-auth.ut42tech.com`                   | `localhost`                                                                      |
  | trusted origins | the auth host, `https://moxia.ut42tech.com` | account-web's and mr-web's dev origins, including the LAN addresses headsets use |

- `rpName` is `moxia`.
- The secret is `BETTER_AUTH_SECRET` (`bindings.secret()`); locally it comes from
  `.dev.vars`, in tests from the test config.
- Sessions _(my call)_: 30 days, renewed when used after a day (`expiresIn`, `updateAge`).
  A headset used at least once a month stays signed in; signing out ends it at once.
  Checked on hardware in step 5.
- The database binding is `DB`, `bindings.d1({ name: 'moxia-auth' })`. The database is
  created automatically on the first deploy (step 5).

### Device sign-in (step 3)

- One device client id, `mr-web` _(my call)_. `validateClient` refuses any other, so the
  device endpoints cannot be used by unknown clients. Native clients get their own ids
  later.
- `verificationUri` is `account-web`'s `/device`: the auth host in production,
  `https://localhost:8789/device` in development.
- In development a phone cannot run a passkey ceremony on a LAN address (ADR 0012), so a
  headset's code is approved on the developer's computer at `localhost`. Approving on a
  phone works only in production. This is why phones are used only in step 5.
- The headset shows the code and the approval page's address, and no QR code: its screen is
  seen only by the person wearing it (decided while planning step 3).
- The approval page never takes the code from its URL. A link with someone else's code is
  how device-code phishing works, so the person types the code their headset shows.
- The approval page signs in with a passkey, shows which device asks, approves or denies,
  then signs out (ADR 0012).
- In mr-web, the sign-in screen and the signed-in state are a 2D page shown before mixed
  reality. The session token is kept in `localStorage` _(my call)_: the headset must stay
  signed in after the browser is closed, and the token is a bearer token, not a cookie.
  mr-web's 2D pages are React, with the IWSDK scene started only after them (ADR 0022,
  decided while planning step 3); the room list (spec 0002) is built the same way.

### Room tickets (step 4)

- `api` checks a bearer token by calling `auth` over the service binding (Better Auth's
  get-session). No result means 401.
- `POST /rooms/:roomId/ticket` (signed-in) returns a ticket: user id, display name, room
  id and expiry (60 seconds), signed with HMAC-SHA-256 and a secret only `api` has
  (`TICKET_SECRET`).
- `GET /rooms/:roomId/connect?ticket=…` checks the signature, expiry and room id, then
  routes the upgrade to the Room DO with the user's id and name in headers. Without a valid
  ticket it refuses before reaching the room.
- A ticket can be used more than once within its minute _(my call)_. Making it single-use
  needs shared state for a one-minute window; the ticket is already bound to one user and
  one room.

### Step 5: first deploy and hardware

Done on 2026-12-02: `docs/plans/2026-12-02-sign-in-step5-plan.md`.

- Every outward action (creating the D1 database and secrets — `api`'s `TICKET_SECRET`
  too — the DNS placeholder and
  routes of ADR 0018, the first deploy) is listed in step 5's plan and done one at a time.
- Checked on hardware: every spec 0003 acceptance criterion, with a Quest headset and a
  phone, including two accounts' passkeys on one phone.
- Then ADR 0012 becomes Accepted and ADR 0018's routing item is ticked.
- Found in step 3 and left to step 5:
  - Rate limiting. Better Auth's limiter is on only when `NODE_ENV` is `production`, and
    by default it counts in memory, per isolate. The device plugin limits `/device` to 5
    requests per IP per code lifetime (30 minutes). An operator approving several headsets
    from one phone on the lab's network can reach that. Decide the storage, the client IP
    header (`cf-connecting-ip`) and the `/device` rule, and approve several headsets in a
    row on hardware.
  - Cleanup. Remove `deviceCode` rows that expired and were never polled again, with the
    expired `verification` rows (step 2).

## Steps

Each step is one pull request. Its implementation plan is written when the step starts, so
it can use what the previous step found.

| Step | Pull request                                                                                                                           | Checked by hand before merge                                                               |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 1    | Better Auth with D1 in `services/auth`: configuration, plugins, committed migrations                                                   | `pnpm dev`: auth starts, local migrations apply, `/api/auth/get-session` answers           |
| 2    | `apps/account-web` (React, Tailwind CSS, shadcn/ui) with `/invite/…`; the invite table, endpoint and command; `auth` moves to `/api/*` | create an invite with the command, register a passkey at `localhost`, reuse refused        |
| 3    | Device sign-in: mr-web's sign-in screen and sign-out; `account-web`'s `/device`                                                        | an mr-web tab is signed in by approving its code at `localhost`; sign-out shows a new code |
| 4    | `api` checks sessions; room tickets; the room WebSocket requires a ticket                                                              | a signed-in mr-web tab connects to a room; without a session it is refused                 |
| 5    | Deploy and hardware verification; ADR 0012 Accepted                                                                                    | spec 0003's acceptance criteria on a headset and a phone                                   |

### Step 1 in detail

- Add `better-auth` and `@better-auth/passkey` at exact versions (1.7.28), as the repo pins
  its other dependencies.
- `services/auth/src/auth.ts` builds the Better Auth instance from `env` per request (D1
  is only reachable through `env`). `src/index.ts` mounts its handler on `/api/auth/*`;
  `/health` stays where it is until step 2 moves `auth` to its route.
- `services/auth/migrations/` holds the generated SQL. A package script regenerates it from
  the configuration with Better Auth's migration API.
- Tests (Workers runtime, migrations applied to the test D1):
  - after the committed migrations, Better Auth reports nothing left to migrate (drift);
  - email sign-up and email sign-in are refused;
  - get-session without a token returns no session;
  - the production configuration has `rpID` `moxia-auth.ut42tech.com` and the production
    base URL, and trusts `https://moxia.ut42tech.com`;
  - the existing `/health` and CORS tests still pass.
- ADR 0012's email item is already settled by this design's pull request. `AGENTS.md` and
  `services/auth`'s README (if any) gain the migration commands.

## Left to the builder

- The exact names of package scripts and of files inside `services/auth/src`.
- How `cloudflare.config.ts` passes per-mode Better Auth settings (vars or a small config
  module), as long as production is the default and tests can read both modes.
- Whether `vp dev` applies local migrations itself or the README tells the developer to
  run the command first.
