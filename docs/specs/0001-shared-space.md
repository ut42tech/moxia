# 0001: Shared space for co-located headsets

- Status: Draft
- Related: ADR 0003 (how the client gets the shared space), spec 0002 (rooms)

## Goal

People wearing headsets in the same room see shared virtual content at the same physical
place, without a manual calibration step. Every later multi-user feature (shared panels,
agents placed in the room) builds on this common coordinate space.

## Behavior

1. A user picks a Moxia room (spec 0002), then enters mixed reality (passthrough) in
   Quest Browser.
2. The client asks the browser for the shared space of the physical room and reports its
   UUID to the Moxia room. Until the client is aligned (ADR 0003), the user sees a short
   "aligning" status and public content is hidden.
3. Public content of the Moxia room is placed in the shared space's coordinates, so every
   co-located participant sees it at the same physical spot. The UUID is used only for
   coordinates; it does not choose the Moxia room.
4. Each user sees every other participant's name just above their head, and one shared test
   object. The people themselves are in the room, so nothing covers their face: the head
   marker (a head with a nose, for checking the alignment) shows only when switched on from
   the window's Status page, on that headset only. Any user can grab and move the test object; the others see it move.
5. A headset that enters after others first gets a temporary space of its own. When the
   browser replaces it with the others' space, the client becomes aligned; it stays in the
   same Moxia room and then sees the content where the others see it. The first headset
   becomes aligned when it is alone in the Moxia room or when another participant reports
   the same UUID, without waiting on a timer.
6. A user who exits and re-enters mixed reality rejoins the others in the same Moxia room.
   When everyone has left, the shared space is gone; the next session gets a new one
   (spec 0002 says what happens to the room's objects).
7. Every piece of content is either **public** (seen by everyone in the Moxia room, at the
   same place) or **private** (seen only by its user). Public content is owned and synced by
   the room. Private content exists only in its user's client and is never sent to the
   other participants. There is no visibility for a subset of the participants. This spec
   only uses public content; it fixes the boundary so later features can use both.
8. If the shared space is not available (the browser flag is off, another browser, or the
   desktop emulator), the client falls back to its local space and says it is not
   co-located. Two emulator tabs in the same Moxia room still see each other's markers.

## Acceptance criteria

- [x] With two Quest headsets in one physical room and the same Moxia room, each user
      sees the other user's head marker at the other user's real head.
- [x] The shared test object appears at the same physical spot on both headsets, checked by
      both users pointing at it with a controller.
- [x] Each headset can show its shared-space UUID and alignment state, and both headsets
      report the same UUID once aligned.
- [x] Moving the test object on one headset moves it on the other while it is being moved,
      not only after release.
- [x] A headset that enters mixed reality after the others sees the test object where they
      see it, without a reload.
- [x] A user who exits and re-enters mixed reality sees the other user's marker again
      without reloading the page.
- [x] Room state sync goes only through Moxia services; no third-party signalling or relay
      service is used.
- [x] With the shared space unavailable, the app shows that it is not co-located, and two
      desktop emulator tabs in the same Moxia room see each other's markers.
- [ ] Also checked with a Quest 3 and a Quest 3S together, and with three or more headsets.

## Out of scope

- Manual calibration (e.g. touching reference points) as a fallback for real headsets.
- Headsets other than Meta Quest; remote users.
- Keeping content at the same physical place across sessions (persistent anchors).
- Avatars beyond a head marker, voice, agents, and private content.
- Accounts: users sign in (spec 0003), and a participant is one connection to the room, so
  it stays the same across exiting and re-entering mixed reality.
- Access control on the deployed endpoints. It must be decided before any model call is
  wired up: an open endpoint would let anyone spend AI credits.
