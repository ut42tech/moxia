# Shared space (spec 0001): design

- Date: 2026-12-03
- Status: Draft (design, before the implementation plan)
- Related: spec 0001, spec 0002, ADR 0003, 0010, 0014, 0025, `docs/architecture.md`,
  `docs/plans/2026-12-02-rooms-design.md`

## Intent

Rooms (spec 0002) exist and can be joined. The next feature in dependency order is the
shared space: people wearing headsets in one physical room see shared content at the same
place, and see where the others are. Shared panels, objects and agents placed in the room
all build on it. ADR 0003 (Quest Browser's experimental `shared` reference space) stays
Proposed until this runs on headsets.

The work is done without a headset, and checked on headsets afterwards. So everything that
can be checked without one is checked by tests first: alignment rules with a fake reference
space in unit tests, the room's rules in Workers tests, and two users' sync in end-to-end
tests with the XR emulator (which has no shared space, so it runs the "not co-located"
path of spec 0001 behavior 8). The headset check then only has to confirm what the
emulator cannot: the real `shared` space and that content sits at the same physical spot.

## Goals

- Spec 0001's behavior 1–8, built so that every acceptance criterion can be checked on two
  Quest 3S headsets in one session.
- These criteria are checked by tests before any headset is used:
  - with the shared space unavailable, the app shows it is not co-located, and two
    emulator tabs in one room see each other's markers (e2e);
  - moving the test object on one client moves it on the other while it is held (e2e);
  - re-entering mixed reality shows the other user's marker again without a reload (e2e);
  - room sync goes only through moxia services (by construction; no other service is
    called);
  - the alignment rules of ADR 0003 (unit tests with a fake reference space).
- The throwaway wiring view and the IWSDK starter content (robot, labels, welcome panel) are
  replaced by this feature's UI.
- Every step ends with `pnpm check && pnpm test && pnpm e2e` passing.

## Non-goals

- Private content (behavior 7 only fixes the boundary; nothing private is built yet beyond
  the status panel, which is the user's own UI).
- Hands and controllers of other users (head markers only), avatars, voice.
- Persisting the test object beyond the session, or logging it (spec 0002's `room_items`
  comes with real shared objects).
- Reconnecting after a dropped WebSocket (still reported, as today).
- A fake shared space inside the app for the emulator (rejected: approach B below).

## Approaches

How alignment is checked without a headset:

| Approach                                                                                 | Trade-off                                                                                                                                                                                      |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. Fakes only in tests** (chosen)                                                      | No test-only code in the app. The alignment rules are unit-tested with a fake reference space; the emulator e2e runs the not-co-located path. The real API is first met on the headset.       |
| B. A dev-only fake shared space in the app (`?fakeShared=…`), driven by the emulator e2e | The "aligning → aligned" path runs end to end in a browser, but adds dev-only code to the app, and the fake can drift from the real API (property names, `reset` timing) without anyone seeing. |

The user chose A: the headset check the next morning finds any mismatch with the real API.

Where alignment is decided:

| Approach                                                                                       | Trade-off                                                                                                                                                          |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Client decides** (chosen): the room lists each participant's space UUID; the client applies ADR 0003's three rules | Rule 1 (`reset`) is only visible to the client, so all three rules live in one place, in a DOM-free class that is easy to unit-test. The room stays a relay. |
| The Room DO decides and sends `aligned`                                                        | Rules 2 and 3 move to the room, but rule 1 stays in the client: the decision is split across two places.                                                         |

## Design

### Session and reference space (mr-web, `src/scene/`)

- Before `World.create`, `navigator.xr.requestSession` and `offerSession` are wrapped to add
  `'shared'` to `optionalFeatures` (ADR 0003).
- `World.create` is given the project options with
  `xr.referenceSpace = { type: 'shared', fallbackOrder: ['local-floor'] }`. The config file's
  schema does not list `shared`, so this is set in code, not in `iwsdk.config.json`. IWSDK
  probes each type in order (`resolveReferenceSpaceType`), so a browser without the feature
  (the emulator, the flag off) falls back to `local-floor`.
- When a session starts, the client reads which space was granted from three.js
  (`renderer.xr.getReferenceSpace()`): a space with a UUID (`space.UUId` in Quest Browser's
  sample; read defensively, and shown on screen so the headset check can confirm the name)
  is shared; otherwise the client is **not co-located**.

### `SharedSpace` (mr-web, `src/room/`, no DOM, no IWSDK)

One per XR session. State: `local` (not co-located), `pending` or `aligned`, plus the
current UUID.

- `local`: no shared space. Poses and public content work in the local space (behavior 8).
- `pending` → `aligned` when (ADR 0003; participants reporting no space do not count):
  1. the space fires `reset` (a headset that joined later);
  2. another participant in the room reports the same UUID;
  3. it is the only participant in the room that reports a UUID.
- Aligned stays aligned for the rest of the session; a later `reset` only changes the
  coordinates and the reported UUID.
- Every UUID change is reported to the room. Leaving XR reports no space; a new session is
  a new `SharedSpace`.
- Input: the reference space (`EventTarget` with a UUID) and the participants list. Unit
  tests pass a fake for both.

### Protocol (`@moxia/protocol`, `PROTOCOL_VERSION` 2)

New messages are a breaking change for a client talking to an old room (the room closes the
socket on an unknown message), so the version is bumped: a mismatch fails at `hello`
instead of mid-session.

Client → room:

| Message                                      | Meaning                                                           |
| -------------------------------------------- | ----------------------------------------------------------------- |
| `space { uuid: string \| null }`             | this connection's shared-space UUID, or none                      |
| `head { position, quaternion }`              | this connection's head pose in room coordinates                   |
| `grab { itemId }`                            | wants to hold the item                                            |
| `move { itemId, position, quaternion }`      | moves the item it holds                                           |
| `release { itemId, position, quaternion }`   | lets go of the item, where it was let go                          |

Room → client:

| Message                                                    | Meaning                                                                |
| ---------------------------------------------------------- | ---------------------------------------------------------------------- |
| `participants` (existing), each entry gains `space`        | sent on join, leave and every `space` change                           |
| `head { connectionId, position, quaternion }`              | another participant's head; never echoed to the sender                 |
| `item { itemId, position, quaternion, heldBy }`            | the item's state; sent on join, on grab, move and release              |

`position` is `[x, y, z]` metres and `quaternion` `[x, y, z, w]`, finite numbers.

### Room DO (`services/room`)

- `space` is kept on the socket's attachment and broadcast with the participants list.
- `head` is relayed to every other joined socket and not stored (ADR 0010: poses in
  memory).
- One item for now, the **test object** (`itemId: 'test-object'`), starting at
  `[0, 1, -1]` (1 m in front of the room origin, about table height; my call) with no
  rotation. Its state (pose, holder) is session state, kept in the DO's storage (ADR 0010),
  so it survives the DO hibernating between messages: every accepted grab, move and release
  is written (one holder, at most 20 writes a second). It is sent to each client right
  after `welcome`, and deleted when the last participant leaves (spec 0002 behavior 6).
- The DO keeps no head poses. A client that joins learns the others' heads from their next
  `head`, which every client sends at least once a second (below).
- One holder at a time: `grab` is accepted when nobody holds it; otherwise it is ignored and
  the current state is sent to the requester. Only the holder's `move` and `release` are
  accepted. A holder that disconnects releases it where it was.
- Messages from a socket that has not said `hello`, or that do not parse, still close it
  (1008), as today.

### What the client shows and sends (mr-web, `src/scene/`)

- While `pending`, public content (markers, test object) is hidden and nothing is sent but
  `space`. In `local` and `aligned`, everything is shown and sent.
- Head pose: sent at most 20 times a second when it changed, and at least once a second
  otherwise, so a client that joins sees everyone within a second (my call). Other
  participants' heads are drawn as a simple marker with their name, one per connection,
  and removed when they leave the participants list.
- Test object: a cube with IWSDK's `OneHandGrabbable` (and `DistanceGrabbable` if it suits
  the emulator check; builder's call). When IWSDK's `Grabbed` qualifies, the client sends
  `grab` and, once the room names it the holder, `move` at most 20 times a second; on
  disqualify, `release`. While someone else holds it, it follows the room's `item` state.
- Status UI, private to the user: a small panel attached to the left controller (or hand)
  showing the room, the state (位置合わせ中 / 共有空間で位置合わせ済み / 同じ場所にいません), the UUID,
  and who is in the room. The same text is shown as DOM over the page for the desktop and
  the emulator, and end-to-end tests read it. It keeps the wiring view's lines that
  `e2e/src/rooms.ts` reads (`room:`, `welcome from room`, `participants:`) and adds the
  state, the UUID, each other head's position and the test object's position and holder,
  rounded to centimetres.

### Tests

- Unit (mr-web): `SharedSpace` with a fake reference space and participant lists, covering
  every rule, `reset` after aligned, and leaving XR. Protocol schemas.
- Workers (room): `space` in participants; `head` relayed to others and not echoed; grab
  refused while held; only the holder moves; a holder's disconnect releases; the item is
  cleared when the room empties and kept across hibernation (storage).
- End-to-end (local, emulator): two users in one room enter XR; both show 同じ場所にいません;
  A's headset moves and B sees A's head there; A grabs the test object with the emulated
  controller and moves it, and B sees it move before A lets go; B exits and re-enters XR
  and sees A's head again without a reload.
- Agent checks in the managed browser (one user): enter XR, grab and carry the cube with
  `iwsdk xr`, screenshot the status panel.

### Headset check (on site)

Written into the implementation plan as a checklist for two Quest 3S with the "WebXR
experiments" flag on: each headset shows its UUID and state; both report the same UUID
once aligned; markers at the real heads; the cube at the same spot when both point at it;
moving it on one moves it on the other while held; a late headset sees the cube where the
others do without a reload; exit and re-enter shows the other marker again. Any mismatch
with the real API (the UUID property, when `reset` arrives) is fixed then. ADR 0003 becomes
Accepted when the two-headset checks pass; 3+3S and three or more headsets stay open.

## Spec changes

Spec 0001's out-of-scope line about "no user accounts, an anonymous id in the browser" is
out of date: users sign in (spec 0003) and a participant is one connection. It is replaced
by that.

## Left to the builder

- File and class names inside `src/scene/` and `src/room/`, and how the scene reads room
  state (a system per concern, or one).
- The marker's look and the panel layout, within IWSDK UIKit.
- Smoothing of remote poses (none, or a short interpolation).
- How the end-to-end test presses the emulated controller's squeeze (IWER's device API), and
  whether the cube also gets `DistanceGrabbable`.
