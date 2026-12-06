# 0028: What an agent makes is kept in the agent's scope

- Status: Accepted
- Date: 2026-12-05
- Related: ADR 0010, 0015, 0024; changes architecture rules 3 and 6

## Context

The agent's first feature (spec 0009) makes content for one user: a summary only that user
sees. Architecture rule 6 says private content lives only in its user's client, and rule 3
says the room owns the log and the agent owns only its memory. Neither says where a private
output is kept after it is made, or how it reaches its user. Rule 6 leaves the room relaying
private content without saying it keeps none.

## Decision

- **The room is public.** Its live state and its log hold only what everyone in the room
  sees. Two people in one room never see different room content.
- **The agent's scope is private.** What a user's agent makes for its user (summaries, later
  images) is kept by that agent, with the room it was made in and the times. It is separate
  from long-term memory (ADR 0015): outputs are a plain record of what was made; memory is
  what the agent distils about its user after a room.
- **Storage**: a new D1 database `moxia-agent`, written only by the agent (ADR 0024). Table
  `agent_outputs`: id (the request id), user_id, room_id, kind (`summary`), requested_at,
  completed_at, status, text, model, keyed by (user_id, id): the client picks the request
  id, so it is unique only within one user's outputs. ADR 0015's `agent_memory` will live in the same
  database later.
- **Delivery (approach A)**: the agent pushes text to its user through the room. It calls
  `RoomRpc.deliver(roomId, userId, output)` with batched updates (about every 150 ms); the
  room forwards each to the user's open sockets in that room as `agent-output`, and to no
  one else. With no socket open, it drops it. The room relays and keeps nothing. Each message
  carries the full text so far, so a lost or reordered message costs nothing.
- **Sharing is pasting.** Making a private output public will copy it into the room as a
  shared item, attributed to the user who shared it (rule 7). Not in this feature.
- Deleting the outputs made in a room, with its memories, when an operator removes the room
  is planned (spec 0004, open question), not built.

## Alternatives

- The room calls the agent, which returns a stream the room pipes to the sockets: fewer
  calls, but the room holds a call open per request, and agent-initiated output would need
  a second path.
- The client talks to its agent directly through a second WebSocket: lowest latency, but a
  second socket per client, against ADR 0014 (one WebSocket to the room).
- Keeping private outputs in the room's log with a visibility flag: one table, but the room
  would store what not everyone may see, and a missed filter would leak it.

## Consequences

- Architecture rule 3 now says what the agent owns beyond memory; rule 6 says the room
  relays private messages and keeps none.
- A second RPC per batch (about every 150 ms while streaming) from agent to room.
- `moxia-agent` needs a migration set and its own binding, like `moxia-room`.
- Agent-initiated features reuse the same path unchanged.

## Amended 2026-12-06 (spec 0011)

- **Pictures** are a second kind of output. A picture's file is in R2 at `images/<imageId>`,
  written once by the agent's image Workflow (ADR 0013) and never changed; the key names no
  user or room. The agent's record of it is a row in `agent_images` in `moxia-agent` (one row
  per drawing, from the request on, so a drawing in progress is listed too). `agent_outputs`
  stays one row per finished text output.
- **Sharing is by reference, not pasting.** Sharing a picture adds a row to the room's
  `shared_items` that points at the same image id; no file is copied. This replaces "Sharing
  is pasting" above for pictures: files are immutable, so a copy per share would only cost
  storage, and a later "add to my gallery" becomes one more reference.
- **Who has a file is said by references** (a gallery row, a share row). R2 itself has no
  owner. Who may read a file follows from them: its owner, and any signed-in user once it has
  been shared into a room. Removing a reference never removes the file under another; files
  nothing refers to are removed later by a background job (not built yet).
