# Rooms (spec 0002): design

- Date: 2026-12-02
- Status: Draft (design, before the implementation plans)
- Related: spec 0002, ADR 0010, 0014, 0022, 0024, `docs/architecture.md`,
  `docs/plans/2026-11-28-sign-in-design.md`

## Intent

Sign-in (spec 0003) is done and deployed. Features are built in dependency order: sign-in,
then rooms (spec 0002), then the shared space (spec 0001). A room is one ongoing discussion,
like a chat thread; the shared space and everything after it need a real room to happen in.

Today a signed-in mr-web goes straight from 「続ける」 into the scene, and any string is a
room id: a ticket is issued for a room that does not exist, and the throwaway wiring view
joins a room called `wiring`. This design gives rooms their record, their list and a way
to pick one.

## Goals

- These spec 0002 acceptance criteria are met:
  - the room list shows existing rooms and creates new ones before entering mixed reality;
  - two users who pick the same room are in the same room; users who pick different rooms
    are not, even in the same physical space;
  - after everyone leaves and rejoins a room, it is the same room (same id);
  - a room a user has renamed keeps that name;
  - there is no delete action for regular users, in the UI or in the API.
- `rooms` lives in `room`'s own D1 database (ADR 0024), written only by the Room DO.
- Every step ends with `pnpm check && pnpm test` passing and a hand check described in its
  pull request.

## Non-goals

These spec 0002 criteria need features that do not exist yet. They are met by the feature
that produces what they talk about, and ticked then:

- Titling a room from its conversation: needs utterances (speech, ADR 0009).
- Keeping the conversation in the log: needs utterances.
- Clearing placed objects when the room empties, while the log lists them: needs shared
  objects (spec 0001) and `room_items`.

Also not in this design:

- Per-user room permissions. Any signed-in user sees and joins every room (spec 0002). On
  2026-12-02 it was confirmed that this is fine for research: accounts are invite-only, and
  participants seeing other pairs' room titles is acceptable.
- The console's room management, and the operator's way to remove a room.
- `utterances`, `room_items`, `users`: each is created with the feature that writes it.
- Changing rooms without going back through the list (inside mixed reality).

## Anti-goals

- A room id that is not in `rooms` getting a ticket or a connection.
- Any service other than the Room DO writing `moxia-room`.
- A delete route, even an unused one.
- A temporary room or a fixed room id kept for convenience (the wiring view's `wiring`
  room goes away; it joins the picked room).

## Approaches considered

### Where the room tables live

| Approach                                                                    | Why / why not                                                                                                                                                                       |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **One D1 per writing service; `room` owns `moxia-room` (chosen, ADR 0024)** | The writer owns schema, migrations and deploy order, as `auth` already does. The room log stays in one database for export.                                                         |
| One D1, schema in `packages/db`                                             | The literal reading of ADR 0010, but the schema lives away from its only writer, and applying migrations belongs to no service.                                                     |
| One D1, migrations per service                                              | Several migration histories in one database. Rejected.                                                                                                                              |
| One D1 behind a data Worker that does every write                           | Considered on 2026-12-02. The Worker would know every domain's tables, room rules would end up outside the room or the Worker would only relay, and every write takes one more hop. |

## Decisions in this design

Items marked _(my call)_ were decided while writing this design and can be changed in
review.

### The `rooms` table

In `moxia-room`, migrations in `services/room/migrations/`, written by hand (no generator,
unlike `auth`'s) _(my call)_:

| Column           | Type             | Meaning                                                               |
| ---------------- | ---------------- | --------------------------------------------------------------------- |
| `id`             | TEXT primary key | a UUID chosen by `api` when the room is created                       |
| `title`          | TEXT, nullable   | null until someone (later: moxia) names the room                      |
| `created_by`     | TEXT             | the creating user's id (from `auth`; no foreign key across databases) |
| `created_at`     | INTEGER          | Unix milliseconds                                                     |
| `last_active_at` | INTEGER          | Unix milliseconds; the list is ordered by it, newest first            |

- **The default title is not stored** _(my call)_. `title` is null until named, and
  clients show the creation date and time in the viewer's time zone (for example
  「12月2日 14:30」). This is spec 0002's "default title (date and time)" as people see it,
  and it makes the later rule "an automatic title only replaces the default" a single
  check: moxia titles a room only while `title` is null. A user can rename at any time,
  including after moxia has titled it.
- A title is trimmed, 1–80 characters, one line _(my call)_. The Zod schema is in
  `@moxia/protocol`, so `api` and mr-web check the same rule.
- `last_active_at` is set when the room is created and each time a participant joins
  _(my call)_; later also on each utterance. Renaming does not count as activity.

### Who does what

- **`room` (Room DO) is the only writer** (ADR 0010, 0024). New RPC methods on `RoomRpc`:
  - `create(room)`: inserts the row (`id`, `created_by`, `created_at`, `last_active_at`).
  - `rename(id, title)`: updates that row's `title`.
  - On each accepted WebSocket, the DO updates `last_active_at`.
    The DO is addressed by the room id (`getByName(id)`), as today. Every RPC takes the room
    id as an argument, and the WebSocket path reads it from the socket's attachment; the DO
    does not rely on reading its own name from `ctx.id` _(my call)_.
- **`api` reads `moxia-room` and asks the Room DO to write** (`SELECT` only in `api`):

  | Route                    | Does                                                                                                                       |
  | ------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
  | `GET /rooms`             | every room, newest activity first: `id`, `title`, `createdAt`, `lastActiveAt` _(no paging; a lab has few rooms — my call)_ |
  | `POST /rooms`            | picks a UUID, asks that Room DO to `create`, returns the room                                                              |
  | `PATCH /rooms/:id`       | validates the title, asks the Room DO to `rename`; 404 for an unknown room                                                 |
  | `POST /rooms/:id/ticket` | as today, but 404 for an unknown room                                                                                      |
  | `GET /rooms/:id/connect` | unchanged: it trusts the ticket, which only exists for a known room                                                        |

  All need a signed-in user (`requireUser`). For `PATCH` and the ticket, `api` looks the
  room up in `moxia-room` first and answers 404 itself; the Room DO is only asked to write
  a room that exists _(my call)_. There is no `DELETE`; a test checks that it is refused.

- Room ids are UUIDs from now on; `ROOM_ID` in `api` narrows to that form _(my call)_.

### Who is in the room

Spec 0002's "two users who pick the same room are in the same room" has to be visible to be
checked, and spec 0001's head markers need the same list. The Room DO keeps its sockets
(hibernation API, ADR 0014); each socket's attachment already holds the user.

- After `hello`, the DO sends `welcome` and then broadcasts a `participants` message (each
  participant's user id and name) to every socket in the room; it does so again when a
  socket closes. The schema goes into `@moxia/protocol`; it is additive, so
  `PROTOCOL_VERSION` stays 1 _(my call)_.
- A user with two tabs open in one room appears twice (one entry per connection, each with
  a connection id) _(my call)_: it is two clients, and spec 0001 needs one head per
  connection.

### mr-web

- After sign-in, **the room list replaces 「続ける」** (spec 0002 behavior 1). It is a React
  page in `src/pages/` with `@moxia/ui` (ADR 0022): the account name and sign-out at the
  top, 「新しいルーム」, then the rooms, each with its title (or the date and time) and a
  way to rename it. Picking a room, or creating one, enters that room. _(Layout: my call;
  the builder may adjust.)_
- The scene is started with the picked room. The throwaway wiring view joins that room
  instead of `wiring`, shows its title, and lists the participants it receives. It is
  still throwaway: spec 0001 replaces it.
- The room client (ticket, WebSocket, messages) moves out of the wiring view into its own
  module in mr-web (for example `src/room/`), with no DOM, so spec 0001 builds on it
  _(my call)_. It stays in mr-web until a second app needs it (architecture: `room-client`).
- Going back to the list is a page reload _(my call)_: the IWSDK World starts once per page,
  and changing rooms inside mixed reality is out of scope.

### Development and deploy

- `room` gets `db:migrate:local` / `db:migrate:remote` like `auth`, with a fixed local ID
  that `api`'s config also uses. Whether `api` and `room` really share one local database
  inside `api`'s dev server is the first thing step 1 checks (ADR 0024).
- `api`'s Workers tests apply `room`'s migrations to their D1, so `api` is tested against
  the real schema.
- Production: `moxia-room` is created, migrated and its ID pinned in both configs before
  step 1 is merged, because merging deploys through Workers Builds (ADR 0011). Each outward
  action is listed in step 1's plan and done one at a time.

## Steps

Each step is one pull request. Its implementation plan is written when the step starts.
Step 1's plan is `docs/plans/2026-12-02-rooms-step1-plan.md` (merged as PR #20); step 2's is
`docs/plans/2026-12-02-rooms-step2-plan.md`.

| Step | Pull request                                                                                                                          | Checked by hand                                                                                                                                                                                                                |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | `moxia-room` and `rooms`; Room DO `create` / `rename` / `last_active_at`; `api`'s room routes; tickets only for known rooms; ADR 0024 | before merge, with `curl` against `pnpm dev`: create, list, rename, unknown room 404, no delete. After merge, the same against production                                                                                      |
| 2    | mr-web's room list; joining the picked room; `participants` over the WebSocket; the room client module                                | before merge, two accounts in two browser profiles (tabs of one origin share `localStorage`, so they would be one account): same room sees both, different rooms do not, rejoin is the same room. After merge, on two headsets |

Step 1 findings: the production database was created first (`6d35dc1f…`, APAC), so its ID
was pinned from the first commit; api's tests run the bound `room` Worker with the same D1 by
ID; until step 2, the throwaway wiring view joins the most recently active room.

Step 2 findings: a repeated `hello` closes the socket with 1008 (otherwise a client could make
the room re-broadcast at will); `RoomConnection` reports a close after `welcome`
(`onClosed`), with no reconnect yet; `packages/ui` exports `./hooks/*` so the shadcn CLI
resolves its aliases.

ADR 0024 becomes Accepted after step 1 runs in production (the shared local database is
checked in that step too). After step 2, spec 0002's checklist ticks the five criteria
in Goals; the other three stay open for their features.

## Left to the builder

- File and function names inside `services/room/src`, `services/api/src` and mr-web.
- The exact layout of the room list and the rename control (a dialog or inline), within
  `@moxia/ui`'s components.
- Whether the Room DO keeps a small class (for example `RoomRecord`) for its D1 writes, as
  ADR 0010 sketches `RoomLog`.
