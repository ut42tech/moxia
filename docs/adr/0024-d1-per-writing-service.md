# 0024: One D1 database per writing service

- Status: Accepted (2026-12-03: rooms step 1 runs in production, and `pnpm e2e:prod` passes
  against it)
- Date: 2026-12-02
- Amends: 0010 (where the kept tables live)

## Context

ADR 0010 keeps everything that lasts in D1, gives each table one writing service, and lets
any service read. It speaks of "D1" as one database but does not say who owns its schema.
`auth` already has a database of its own (`moxia-auth`, ADR 0012), with its migrations and
`db:migrate` scripts inside `services/auth`.

The room list (spec 0002) needs the first table outside `auth`: `rooms`, written by the Room
DO and read by `api`. Later come `utterances` and `room_items` (Room DO), `agent_memory`
(Agent DO) and `users` (`api`). The schema has to live somewhere before the first of them.

## Decision

- **Each service that writes tables owns one D1 database**, with its migrations and its
  migration scripts in that service, as `auth` does:

  | Database      | Owner and only writer | Tables                                    |
  | ------------- | --------------------- | ----------------------------------------- |
  | `moxia-auth`  | `auth`                | Better Auth's tables, `invite` (ADR 0012) |
  | `moxia-room`  | `room` (Room DO)      | `rooms`; later `utterances`, `room_items` |
  | `moxia-agent` | `agent` (Agent DO)    | later `agent_memory` (ADR 0015)           |
  | `moxia-api`   | `api`                 | later `users` (profiles)                  |

  A database is created by the first feature that needs it, not before.

- **Another service reads by binding the owner's database** by the same name and ID. D1
  has no read-only binding, so "only the owner writes" is a rule kept in code: a reader's
  code runs `SELECT` only, and every write goes through the owner (for `rooms`, `api` asks
  the Room DO over its binding). `auth`'s database stays private to `auth` (ADR 0012): no
  other service binds it.
- The owner's migrations are applied before any deploy of a reader that needs them.
- The room log (`rooms`, `utterances`, `room_items`) is in one database, so it can be
  exported with SQL as ADR 0010 requires.

## Alternatives

| Alternative                                                             | Why not                                                                                                                                                                                                                                |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One database, schema in a shared `packages/db`                          | The schema of a table would live away from the only service that writes it, and applying migrations would belong to no service                                                                                                         |
| One database, each service keeps migrations for its own tables          | Several migration histories in one database; their order and name clashes have to be managed by hand                                                                                                                                   |
| One database behind a data Worker that does every write (RPC per table) | The Worker must know every domain's tables. A rule such as "an automatic title never replaces a user's" ends up either in it (room logic outside the room) or in the room (the Worker only relays), and every write takes one more hop |

## Consequences

- No SQL join across databases, for example between `users` and `rooms`. Nothing needs one
  yet; a user's name comes from `auth` with the session.
- Exporting a study's data means one export per database: the room log from `moxia-room`,
  agent memory from `moxia-agent`.
- Local development: `room` runs inside `api`'s dev server (ADR 0021), and both bind
  `moxia-room` by the same fixed local ID, so they share one database on disk (checked in
  rooms step 1, 2026-12-02: a room created through the Room DO is listed by `api`, in
  `pnpm dev` and in `api`'s tests). Local migrations therefore go to `api`'s dev state
  (`--persist-to ../api/.cloudflare/state`).
- Each database's production ID is pinned in its owner's `cloudflare.config.ts` and in
  every reader's, as `auth`'s is.
