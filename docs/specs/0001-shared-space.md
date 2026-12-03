# 0001: Shared space for co-located headsets

- Status: Draft
- Related: ADR 0003 (how the client gets the shared space), spec 0002 (rooms)

## Goal

People wearing headsets in the same room see shared virtual content at the same physical
place, without a manual calibration step. Every later multi-user feature (shared panels,
agents placed in the room) builds on this common coordinate space.

## Behavior

1. A user picks a moxia room (spec 0002), then enters mixed reality (passthrough) in
   Quest Browser.
2. The client asks the browser for the shared space of the physical room and reports its
   UUID to the moxia room. Until the client is aligned (ADR 0003), the user sees a short
   "aligning" status and public content is hidden.
3. Public content of the moxia room is placed in the shared space's coordinates, so every
   co-located participant sees it at the same physical spot. The UUID is used only for
   coordinates; it does not choose the moxia room.
4. Each user sees a marker at the head of every other participant, and one shared test
   object. Any user can grab and move the test object; the others see it move.
5. A headset that enters after others first gets a temporary space of its own. When the
   browser replaces it with the others' space, the client becomes aligned; it stays in the
   same moxia room and then sees the content where the others see it. The first headset
   becomes aligned when it is alone in the moxia room or when another participant reports
   the same UUID, without waiting on a timer.
6. A user who exits and re-enters mixed reality rejoins the others in the same moxia room.
   When everyone has left, the shared space is gone; the next session gets a new one
   (spec 0002 says what happens to the room's objects).
7. Every piece of content is either **public** (seen by everyone in the moxia room, at the
   same place) or **private** (seen only by its user). Public content is owned and synced by
   the room. Private content exists only in its user's client and is never sent to the
   other participants. There is no visibility for a subset of the participants. This spec
   only uses public content; it fixes the boundary so later features can use both.
8. If the shared space is not available (the browser flag is off, another browser, or the
   desktop emulator), the client falls back to its local space and says it is not
   co-located. Two emulator tabs in the same moxia room still see each other's markers.

## Acceptance criteria

- [ ] With two Quest 3S headsets in one physical room and the same moxia room, each user
      sees the other user's head marker at the other user's real head.
- [ ] The shared test object appears at the same physical spot on both headsets, checked by
      both users pointing at it with a controller.
- [ ] Each headset can show its shared-space UUID and alignment state, and both headsets
      report the same UUID once aligned.
- [ ] Moving the test object on one headset moves it on the other while it is being moved,
      not only after release.
- [ ] A headset that enters mixed reality after the others sees the test object where they
      see it, without a reload.
- [ ] A user who exits and re-enters mixed reality sees the other user's marker again
      without reloading the page.
- [x] Room state sync goes only through moxia services; no third-party signalling or relay
      service is used.
- [x] With the shared space unavailable, the app shows that it is not co-located, and two
      desktop emulator tabs in the same moxia room see each other's markers.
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
