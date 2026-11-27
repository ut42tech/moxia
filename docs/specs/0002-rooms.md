# 0002: Rooms

- Status: Draft
- Related: spec 0001 (shared space), `docs/architecture.md`

## Goal

A room is one ongoing discussion, like a chat thread: people can start a new room for a
fresh context, or go back to an earlier room and continue where they left off. Each room
keeps its own conversation and context.

## Behavior

1. Before entering mixed reality, the user sees a list of rooms (newest activity first)
   and a "new room" button. This screen is a normal 2D page in the browser.
2. "New room" creates a room with a default title (date and time) that can be renamed.
3. Picking a room joins it. Co-located users pick the same room to be together; nothing
   joins a room automatically.
4. A room keeps its conversation log and state after everyone has left. Joining it again
   continues the same room.
5. Shared objects keep their state when a room is resumed, but not their physical place:
   the shared space (and its origin) is new in every session, so on resume they are placed
   again in front of the first participant.
6. Regular users cannot delete rooms. Removing a room is an operator action (later, from
   the console).

## Acceptance criteria

- [ ] The room list shows existing rooms and creates new ones before entering mixed reality.
- [ ] Two users who pick the same room are in the same room; users who pick different rooms
      are not, even in the same physical space.
- [ ] After everyone leaves and rejoins a room, it is the same room (same id, same log).
- [ ] There is no delete action for regular users, in the UI or in the API.

## Out of scope

- User accounts and per-user room permissions (any user can join any room).
- Keeping objects at the same physical place across sessions (persistent anchors).
- The console's room management.
