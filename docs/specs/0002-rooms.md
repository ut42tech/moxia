# 0002: Rooms

- Status: Draft
- Related: spec 0001 (shared space), `docs/architecture.md`

## Goal

A room is one ongoing discussion, like a chat thread: people can start a new room for a
fresh context, or go back to an earlier room and continue where they left off. Each room
keeps its own conversation and context. The room's title is the title of the discussion,
and the room list plays the part of the conversation history list in an AI chat app.

## Behavior

1. Before entering mixed reality, the user sees a list of rooms (newest activity first)
   and a "new room" button, like the conversation history of an AI chat app. Each entry
   shows the room's title. This screen is a normal 2D page in the browser.
2. "New room" creates a room with a default title (date and time). The title names the
   discussion and can be renamed.
3. Once the conversation has started, moxia titles the room from what has been said, as AI
   chat apps do. It only replaces the default title; a title a user has set is never
   changed.
4. Picking a room joins it. Co-located users pick the same room to be together; nothing
   joins a room automatically. The page's address names the room it is in, so a reload
   opens the same room again, and an address naming a room opens it after sign-in (later
   usable as a link to a room).
5. A room keeps its log after everyone has left: the conversation, and a history of what
   was generated and shared in it. Joining it again continues the same room, with the same
   conversation context.
6. Objects placed in the space last only for the session. When the last participant
   leaves, the room clears them, like tidying up a room. The next session starts with an
   empty space, which may be in another physical place. The log still records that those
   objects were generated and shared.
7. Regular users cannot delete rooms. Removing a room is an operator action (later, from
   the console).

## Acceptance criteria

- [x] The room list shows existing rooms and creates new ones before entering mixed reality.
- [x] Two users who pick the same room are in the same room; users who pick different rooms
      are not, even in the same physical space.
- [x] After everyone leaves and rejoins a room, it is the same room (same id).
- [ ] After everyone leaves and rejoins a room, its log is the same log.
- [ ] After everyone leaves and rejoins a room, no objects from the last session are in the
      space, and the log still lists the objects that were generated and shared.
- [ ] A new room gets a title from its conversation after the conversation has started.
- [x] A room a user has renamed keeps that name.
- [x] There is no delete action for regular users, in the UI or in the API.
- [x] A reload in a room opens the same room; leaving it for the list forgets it.

The ticked criteria were met by the rooms design (`docs/plans/2026-12-02-rooms-design.md`)
and are checked in production by `pnpm e2e:prod` (`e2e/tests/rooms.spec.ts`, ADR 0025). The
open ones are met by the features that produce a conversation log and shared objects.

## Out of scope

- Per-user room permissions (any signed-in user can join any room). Accounts and sign-in
  are spec 0003.
- Keeping objects at the same physical place across sessions (persistent anchors).
- The console's room management.
