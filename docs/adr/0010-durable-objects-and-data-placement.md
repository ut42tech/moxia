# 0010: Durable Objects only for live coordination; the record lives in D1

- Status: Accepted; user identity moved to `services/auth` by 0012 (Proposed); Vectorize
  index for agent memory added by 0015; one D1 database per writing service by 0024
  (Proposed)
- Date: 2026-11-27
- Amends: 0004 (where room and user data are stored), 0005 (adds `services/api`)

## Context

ADR 0004 put one Durable Object per room with SQLite storage, users and the room list in
D1, and one Agent per user. Drawing the result showed the Room DO taking on too much
(participants, speech streams, the log, titles) and left unclear which part reads and
writes which store.

A Durable Object is a single, addressable instance with its own memory and storage that
processes one request at a time. That is what a room needs: every participant connects to
the same instance, which broadcasts poses from memory and settles conflicts (two people
grabbing one object) without a database round trip. Plain Workers are stateless and
cannot do this. A Durable Object's data, however, cannot be queried across objects, and
there are no transactions across objects. Cloudflare's guidance is to make the object the
largest unit that has to change together (here, the room) and not to split it further
without a measured reason.

## Decision

Durable Objects are used only where one live instance is needed:

- **Room DO**, one per room (`services/room`). Client WebSockets terminate here. Inside it,
  plain classes keep the parts apart:
  - `Participant`: head and hand poses, the object it holds, its connection, and its
    `Speech` stream (ADR 0009).
  - `SharedObjects`: public objects placed in the space.
  - `Alignment`: shared-space UUID matching (ADR 0003).
  - `RoomLog`: appends utterances and the generated/shared history to D1, and sets the
    room's title.
- **Agent DO**, one per agent, with the Agents SDK (`services/agent`).

Everything else is a stateless Worker:

- **`services/api`** (Hono): the entry point. Authentication, the room list, creating rooms
  and users, and routing a client's WebSocket upgrade to its Room DO. It holds no live
  state.
- **User** is not a Durable Object. It is rows in D1, read and written through `api`.

Data lives in four places:

| Tier                  | What                                                               | Lifetime                                 |
| --------------------- | ------------------------------------------------------------------ | ---------------------------------------- |
| Memory of the Room DO | poses                                                              | while connected; clients keep resending  |
| Room DO storage       | placed objects, who holds what, alignment state                    | the session; wiped when the room empties |
| D1                    | users, rooms, utterances, generated and shared items, agent memory | kept                                     |
| R2                    | generated images                                                   | kept                                     |

Room DO storage (not plain memory) holds session state because a hibernating Room DO can
be evicted while its WebSockets stay open. Per-connection state uses
`serializeAttachment`.

Each D1 table has one writer; any service may read:

| Table                      | Writer                                                     |
| -------------------------- | ---------------------------------------------------------- |
| `users`                    | `api`                                                      |
| `rooms`                    | Room DO (`api`'s "new room" asks the Room DO to create it) |
| `utterances`, `room_items` | Room DO                                                    |
| `agent_memory`             | Agent DO                                                   |

The Agents SDK's built-in state is used only for transient and scheduling state.

There is no separate fine-grained event log. The room log in D1 is the record of what
happened and can be exported with SQL.

## Alternatives

- **D1 for all state, no Durable Objects**: one database to query, but no live fan-out;
  pose sync and conflict handling would need another realtime server.
- **A Durable Object per user and per participant** (with the room as a hub): mirrors the
  concepts, but every pose update gains a hop between objects, and "who holds what" spans
  objects without a transaction.
- **A separate Durable Object per speech stream**: isolates audio from the room, but
  speech has no state of its own beyond the stream. Split it out if measurements show
  audio slowing the room.
- **Room data in the Room DO's own SQLite**: no network hop per write, but the log could
  not be listed or exported across rooms without visiting every object.

## Consequences

- Utterances and history cost one D1 write each. Speech produces at most a few per second
  per room, which D1 handles.
- `services/api` is an entry Worker, not a domain object; ADR 0005's "one Worker per
  domain object" applies to `room` and `agent`.
- Cross-Worker calls (`api` to the Room DO, the room to agents) use Durable Object bindings
  and service bindings.
