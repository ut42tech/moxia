# 0001: Shared space for co-located headsets

- Status: Draft
- Related: ADR 0003 (how the client gets the shared space)

## Goal

People wearing headsets in the same room see shared virtual content at the same physical
place, without a manual calibration step. Every later multi-user feature (shared panels,
agents placed in the room) builds on this common coordinate space.

## Behavior

1. A user opens moxia in Quest Browser and enters mixed reality (passthrough).
2. The client asks the browser for the room's shared space. Until the space has a UUID,
   the user sees a short "aligning" status and shared content is hidden.
3. The client joins the moxia room found by that UUID (a new room if there is none).
   Headsets in the same physical room end up in the same moxia room on their own: no room
   code to type. The room's coordinates are the shared space's coordinates.
4. Each user sees a marker at the head of every other user in the room, and one shared
   test object. Any user can grab and move the test object; the others see it move.
5. A headset that joins after others may first get a temporary space of its own (and so a
   room of its own). When the browser replaces it with the others' space, the client
   leaves the temporary room, drops anything placed there, and joins the others' room,
   where it sees their content at the right physical spot.
6. A user who exits and re-enters mixed reality rejoins the others. When everyone has
   left, the shared space is gone; the next session starts a new one.
7. Content can be attached either to the shared space (seen by everyone at the same
   place) or to the user's own space (seen only by that user). This spec only uses the
   shared side; it fixes the boundary so later features can use both.
8. If the shared space is not available (the browser flag is off, another browser, or the
   desktop emulator), the client falls back to its local space and says it is not
   co-located. For development, a room can then be chosen with a URL parameter, so two
   emulator tabs can join the same room.

## Acceptance criteria

- [ ] With two Quest 3S headsets in one room, each user sees the other user's head marker
      at the other user's real head.
- [ ] The shared test object appears at the same physical spot on both headsets, checked by
      both users pointing at it with a controller.
- [ ] Moving the test object on one headset moves it on the other while it is being moved,
      not only after release.
- [ ] Two headsets in the same room join the same moxia room without entering a room code.
- [ ] A headset that enters mixed reality after the others ends up in their room and sees
      the test object where they see it, without a reload.
- [ ] A user who exits and re-enters mixed reality sees the other user's marker again
      without reloading the page.
- [ ] Room discovery and state sync go only through the moxia server; no third-party
      signalling or relay service is used.
- [ ] With the shared space unavailable, the app shows that it is not co-located, and two
      desktop emulator tabs opened with the same room parameter see each other's markers.
- [ ] Also checked with a Quest 3 and a Quest 3S together, and with three or more headsets.

## Out of scope

- User accounts. A client identifies itself with an anonymous id kept in the browser, so it
  stays the same across exiting and re-entering mixed reality.
- Access control on the deployed endpoints (deferred until there is data worth protecting).

- Manual calibration (e.g. touching reference points) as a fallback for real headsets.
- Headsets other than Meta Quest; sharing between different rooms or remote users.
- Keeping content in place across sessions (persistent anchors).
- Avatars beyond a head marker, voice, agents, and personal (single-user) content.
