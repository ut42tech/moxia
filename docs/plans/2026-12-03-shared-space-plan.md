# Shared space (spec 0001) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two users in one moxia room see each other's head marker and one shared, grabbable
test object in a common coordinate space: Quest Browser's `shared` space when granted, the
local space otherwise.

**Architecture:** The Room DO relays head poses and owns the test object's state (one holder
at a time, kept in DO storage). mr-web adds `shared` to the XR session, uses it as IWSDK's
reference space with a `local-floor` fallback, and decides alignment in a DOM-free
`SharedSpace` from the room's participants list and the space's `reset`. The scene shows
markers and the cube only when not pending; a status view (DOM and a left-hand panel)
shows the state.

**Tech Stack:** TypeScript, Zod 4 (`@moxia/protocol`), Cloudflare Durable Objects
(hibernatable WebSockets, `ctx.storage`), IWSDK 1.1.0 (`@iwsdk/core`: `OneHandGrabbable`,
`DistanceGrabbable`, `Grabbed`, `GrabSystem.forceRelease`, `world.player`, UIKit), Vitest
via Vite+, Playwright with IWER for e2e.

**Spec:** `docs/plans/2026-12-03-shared-space-design.md` (and spec 0001, ADR 0003).

## Global Constraints

- `PROTOCOL_VERSION` becomes `2`.
- `position` is `[x, y, z]` metres, `quaternion` `[x, y, z, w]`; finite numbers only.
- Test object: `itemId` `'test-object'`, start pose position `[0, 1, -1]`, quaternion
  `[0, 0, 0, 1]`, `heldBy: null`.
- Head pose: at most 20 sends a second when changed, at least one a second otherwise. Item
  `move`: at most 20 a second while held.
- Alignment states: `local` | `pending` | `aligned`; labels 「同じ場所にいません」 /
  「位置合わせ中」 / 「共有空間で位置合わせ済み」.
- While `pending`: markers and the cube are hidden and only `space` is sent.
- The status DOM keeps the lines `room: <label>`, `✓ room hello: welcome from room <id>`
  and `participants: <names>` that `e2e/src/rooms.ts` reads.
- Import Three.js from `@iwsdk/core`, never `three` (apps/mr-web/AGENTS.md). Read
  `apps/mr-web/.claude/skills/iwsdk-grab/SKILL.md` before Task 8 and
  `apps/mr-web/.claude/skills/iwsdk-ui/SKILL.md` before Task 9.
- Run Vite+ through pnpm (`pnpm …`). Every task ends with `pnpm check` clean for the
  packages it touched; the last task runs `pnpm check && pnpm test && pnpm e2e`.

## Review Focus

1. Two clients send `grab` at the same moment → exactly one becomes holder; the other's
   IWSDK grab is force-released and its cube follows the room's state. (Task 3 test, Task 8
   handling.)
2. The holder's tab closes mid-grab → the cube is released where it was and anyone can grab
   it. (Task 3 test.)
3. A `head` or `move` with `NaN`, `Infinity` or a wrong-length array → rejected by the
   schema, so the socket is closed 1008 and nothing is broadcast. (Task 1 test.)
4. Exit and re-enter XR → the old `SharedSpace` stops listening, the room is told the space
   is gone, then the new one is reported; markers come back without a reload. (Task 5 test,
   Task 7 e2e.)
5. A participant leaves → their marker disappears for the others. (Task 7 unit test on the
   marker set.)

---

### Task 1: Protocol v2 messages

**Files:**

- Modify: `packages/protocol/src/messages.ts`
- Test: `packages/protocol/src/messages.test.ts`

**Interfaces:**

- Produces (exported from `@moxia/protocol`):
  - `PROTOCOL_VERSION = 2`, `TEST_OBJECT_ID = 'test-object'`
  - `type Vec3 = [number, number, number]`, `type Quat = [number, number, number, number]`,
    `type Pose = { position: Vec3; quaternion: Quat }`
  - `Participant = { connectionId; userId; name; space: string | null }`
  - `ClientMessage` union: `hello { protocol }`, `space { uuid: string | null }`,
    `head { position, quaternion }`, `grab { itemId }`, `move { itemId, position, quaternion }`,
    `release { itemId, position, quaternion }`
  - `ServerMessage` union: `welcome { protocol, roomId, connectionId }` (gains
    `connectionId`, so a client knows itself), `participants`, `head { connectionId, position,
    quaternion }`, `item { itemId, position, quaternion, heldBy: string | null }`
  - `encodeClientMessage(msg: ClientMessage): string` (new; mirrors `encodeServerMessage`)
  - `itemId` is `z.literal(TEST_OBJECT_ID)`; `uuid` is a string of 1–128 characters or null.

- [ ] **Step 1: Write the failing tests** in `messages.test.ts`:
  - `parseClientMessage` accepts each new client message with valid values.
  - `head` with `position: [0, NaN, 0]`, `[0, Infinity, 0]`, `[0, 0]` and
    `quaternion` of length 3 each parse to `null`.
  - `grab { itemId: 'other' }` parses to `null`; `space { uuid: '' }` parses to `null`;
    `space { uuid: null }` is accepted.
  - `hello { protocol: 1 }` parses to `null` (version 2 only).
  - `parseServerMessage` accepts `participants` whose entries carry `space`, `welcome` with
    `connectionId`, and `item` with `heldBy: null`.
- [ ] **Step 2: Run** `pnpm --filter @moxia/protocol test` → the new tests FAIL.
- [ ] **Step 3: Implement** the schemas: `vec3 = z.tuple([finite, finite, finite])` with
      `finite = z.number().finite()`, `quat` likewise with four; bump `PROTOCOL_VERSION`.
- [ ] **Step 4: Run** `pnpm --filter @moxia/protocol test` → PASS. `pnpm check` will now
      show type errors in `services/room` and `apps/mr-web` (the `space` field); they are fixed
      in Tasks 2 and 4, so commit without running the whole check.
- [ ] **Step 5: Commit** `feat(protocol): v2 messages for spaces, heads and the test object`

### Task 2: Room DO — spaces in the participants list, head relay

**Files:**

- Modify: `services/room/src/room.ts`
- Test: `services/room/src/room.test.ts`

**Interfaces:**

- Consumes: Task 1 schemas.
- Produces: the Attachment gains `space: string | null` (starts `null`); `participants`
  entries carry it; `welcome` carries the socket's `connectionId`.

- [ ] **Step 1: Write the failing tests** (reuse `connect` and `next`; add a helper that
      says `hello` with protocol 2 and collects messages):
  - `welcome` carries a `connectionId` equal to that socket's entry in `participants`.
  - after `space { uuid: 'U1' }` from A, both A and B receive `participants` where A's entry
    has `space: 'U1'` and B's `space: null`.
  - `head` from A reaches B as `head { connectionId: <A's id>, position, quaternion }` and
    A receives no `head`.
  - `head` before `hello` closes the socket with 1008.
  - `head` with `position: [0, null, 0]` closes the socket with 1008 and B receives nothing.
- [ ] **Step 2: Run** `pnpm --filter @moxia/room test` → FAIL.
- [ ] **Step 3: Implement** in `webSocketMessage`: `hello` as today (protocol 2); every
      other message requires `joined`; `space` updates the attachment and calls
      `broadcastParticipants()`; `head` sends to `joined(ws)` minus the sender.
- [ ] **Step 4: Run** `pnpm --filter @moxia/room test` → PASS.
- [ ] **Step 5: Commit** `feat(room): shared-space ids in the participants list; relay heads`

### Task 3: Room DO — the test object

**Files:**

- Create: `services/room/src/test-object.ts`
- Modify: `services/room/src/room.ts`
- Test: `services/room/src/room.test.ts`

**Interfaces:**

- Produces: `class TestObject` in `test-object.ts`, constructed with `DurableObjectStorage`:
  - `state(): Promise<ItemState>` — stored state or the start pose (`ItemState` = the
    `item` server message without `type`).
  - `grab(connectionId: string): Promise<ItemState | null>` — null when someone holds it.
  - `move(connectionId: string, pose: Pose): Promise<ItemState | null>` and
    `release(connectionId: string, pose: Pose): Promise<ItemState | null>` — null unless
    `connectionId` holds it. `release` sets `heldBy: null`.
  - `dropHeldBy(connectionId: string): Promise<ItemState | null>` — releases in place if
    that connection held it, else null.
  - `clear(): Promise<void>` — deletes the stored state.
  - Every accepted change is written to storage under the key `'test-object'`.

- [ ] **Step 1: Write the failing tests**:
  - after `hello`, a client receives `welcome`, then `participants`, then
    `item { itemId: 'test-object', position: [0, 1, -1], quaternion: [0, 0, 0, 1],
    heldBy: null }`.
  - A `grab` → both receive `item` with `heldBy: <A>`; B `grab` then → B alone receives the
    current `item` (still `heldBy: <A>`).
  - B `move` while A holds → nothing is broadcast; A `move` → both receive the new pose;
    A `release` → both receive `heldBy: null` at the release pose.
  - A holds and A's socket closes → B receives `item` with `heldBy: null` at A's last pose.
  - A moves the cube, releases, everyone leaves, a new client joins → it receives the start
    pose (cleared).
  - Hibernation: after A moves and releases, `runInDurableObject` reads
    `ctx.storage.get('test-object')` and finds the released pose.
- [ ] **Step 2: Run** `pnpm --filter @moxia/room test` → FAIL.
- [ ] **Step 3: Implement** `TestObject` and wire it in `Room`: send `item` after the
      `participants` broadcast on `hello`; route `grab`/`move`/`release`; on a refused `grab`
      send the current state to the sender only; in `webSocketClose`/`webSocketError` call
      `dropHeldBy` (broadcast if not null), then `clear()` when no joined socket is left.
- [ ] **Step 4: Run** `pnpm --filter @moxia/room test` → PASS; `pnpm --filter @moxia/room check`
      (or root `pnpm check`) clean for room.
- [ ] **Step 5: Commit** `feat(room): one shared test object with one holder at a time`

### Task 4: RoomConnection speaks v2

**Files:**

- Modify: `apps/mr-web/src/room/room-connection.ts`
- Test: `apps/mr-web/src/room/room-connection.test.ts`

**Interfaces:**

- Consumes: Task 1 (`encodeClientMessage`, `ServerMessage`, `Pose`, `TEST_OBJECT_ID`).
- Produces, on `RoomConnection`:
  - `connectionId: string | null` — from `welcome`; used to know whether this client holds
    the item and to skip its own entry.
  - `send(msg: Exclude<ClientMessage, { type: 'hello' }>): void` — drops the message when
    the socket is not open.
  - `onHead(listener: (msg: HeadMessage) => void): () => void`
  - `onItem(listener: (msg: ItemMessage) => void): () => void`
  - existing `onParticipants`, `onClosed`, `close` unchanged.

- [ ] **Step 1: Write the failing tests** with the existing stand-in socket:
  - `hello` is sent with protocol 2.
  - after `welcome { connectionId: 'c1' }`, `connection.connectionId === 'c1'`.
  - `send({ type: 'head', … })` writes the encoded message; before `connect()` it writes
    nothing and does not throw.
  - `head` and `item` messages reach their listeners; an unsubscribe stops them.
- [ ] **Step 2: Run** `pnpm --filter @moxia/mr-web test` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter @moxia/mr-web test` → PASS.
- [ ] **Step 5: Commit** `feat(mr-web): RoomConnection sends and receives v2 messages`

### Task 5: SharedSpace

**Files:**

- Create: `apps/mr-web/src/room/shared-space.ts`
- Test: `apps/mr-web/src/room/shared-space.test.ts`

**Interfaces:**

- Produces:
  - `type Alignment = 'local' | 'pending' | 'aligned'`
  - `type SpaceSource = EventTarget & { UUId?: unknown; uuid?: unknown }` (the granted
    reference space)
  - `readSpaceUuid(space: SpaceSource | null): string | null` — `UUId`, else `uuid`, when it
    is a non-empty string.
  - `class SharedSpace`:
    - `constructor(space: SpaceSource | null, report: (uuid: string | null) => void)` —
      `local` when `readSpaceUuid(space)` is null, else `pending`; reports the uuid at once.
    - `get alignment(): Alignment`, `get uuid(): string | null`
    - `participantsChanged(participants: Participant[], selfConnectionId: string): void`
    - `onChange(listener: () => void): () => void`
    - `dispose(): void` — removes the `reset` listener and reports `null`.
  - Rules (pending → aligned): `reset` fired; another participant's `space` equals `uuid`;
    no other participant has a non-null `space`. Aligned never goes back. On `reset`, the
    uuid is re-read and reported if it changed.

- [ ] **Step 1: Write the failing tests** with a fake `EventTarget` carrying `UUId`:
  - no space → `local`, reports `null`.
  - space `U1`, others `[{space: null}]` → `aligned` (rule 3, nulls do not count).
  - space `U1`, another with `U2` → `pending`; then that participant reports `U1` → `aligned`.
  - space `T`, another with `U1` → `pending`; `UUId` becomes `U1` and `reset` fires →
    `aligned` and `U1` is reported.
  - aligned, then a participant with a different uuid joins → still `aligned`.
  - `dispose()` → reports `null`; a later `reset` changes nothing.
  - `onChange` fires on every alignment or uuid change.
- [ ] **Step 2: Run** `pnpm --filter @moxia/mr-web test` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(mr-web): SharedSpace decides alignment (ADR 0003)`

### Task 6: Scene foundation — shared session, starter content out, status view

**Files:**

- Create: `apps/mr-web/src/scene/shared-feature.ts`, `apps/mr-web/src/scene/room-link.ts`,
  `apps/mr-web/src/room/room-status.ts`, `apps/mr-web/src/scene/status-view.ts`
- Modify: `apps/mr-web/src/scene/start-scene.ts`, `apps/mr-web/src/scene/components.ts`,
  `apps/mr-web/src/scene/assets.ts`, `apps/mr-web/public/scenes/main.iwsdk.scene.json`
- Delete: `src/scene/wiring-view.ts`, `robot.ts`, `robot-component.ts`, `panel.ts`,
  `public/ui/label-*.uikitml`, `public/ui/welcome.uikitml`, and the scene nodes
  `grab-plinth`, `select-plinth`, `spin-plinth`, `welcome-panel` with their children
  (keep `shadow-catcher` and the lights). Remove the asset entries only those nodes used.
- Test: `apps/mr-web/src/room/room-status.test.ts`, `apps/mr-web/src/scene/shared-feature.test.ts`

**Interfaces:**

- `requestSharedFeature(xr: Pick<XRSystem, 'requestSession' | 'offerSession'>): void` —
  wraps both so `optionalFeatures` includes `'shared'` once (no duplicates, other options
  kept; `offerSession` may be missing).
- `class RoomLink` (`room-link.ts`): owns the `RoomConnection`, the current `SharedSpace`,
  the latest participants, heads (`Map<connectionId, {name, pose}>`) and item state; emits
  `onChange`. `startSession(space: SpaceSource | null)` / `endSession()` create and dispose
  the `SharedSpace`. `get visible(): boolean` is `alignment !== 'pending'` and in a session.
  Stored on `world.globals.room` for systems.
- `statusLines(s: StatusInput): string[]` (`room-status.ts`, pure) where `StatusInput` is
  `{ roomLabel, hello: string, participants: string[] | null, alignment: Alignment | null,
  uuid, heads: {name, position}[], item: {position, holderName} | null }`; numbers rounded
  to 2 decimals. Lines: `room: …`, `✓ room hello: welcome from room <id>` (or `… room hello`
  / `✗ room hello: <error>`), `participants: …`, `space: <state label> (<uuid or ->)`,
  one `head: <name> (x, y, z)` per head, `object: (x, y, z) <held by name | free>`.
- `start-scene.ts`: `requestSharedFeature(navigator.xr)` before `World.create`; passes
  `{ ...projectOptions, xr: { ...projectOptions.xr, referenceSpace: { type: 'shared',
  fallbackOrder: ['local-floor'] } } }` (cast where the type lacks `'shared'`); on the
  renderer's `sessionstart`, `link.startSession(renderer.xr.getReferenceSpace())`; on
  `sessionend`, `link.endSession()`.
- `status-view.ts`: the DOM `pre` box (same style as the wiring view) rendering
  `statusLines` on every `onChange`.

- [ ] **Step 1: Write the failing tests**: `statusLines` for local / pending / aligned with
      heads and a held item; `requestSharedFeature` with a fake `xr` (adds `'shared'` to
      `optionalFeatures` for both calls, keeps `requiredFeatures`, does not duplicate).
- [ ] **Step 2: Run** `pnpm --filter @moxia/mr-web test` → FAIL.
- [ ] **Step 3: Implement**, remove the starter content and `RobotSystem`/`PanelSystem`
      registrations, and check the scene still loads: `pnpm --filter @moxia/mr-web check`,
      then in the managed browser (`cd apps/mr-web && pnpm exec iwsdk browser reload`,
      `iwsdk runtime wait`, `iwsdk xr enter`, `iwsdk browser screenshot`) the status box says
      「同じ場所にいません」 and the console has no errors (`iwsdk browser logs`).
- [ ] **Step 4: Run** `pnpm --filter @moxia/mr-web test` and `pnpm e2e` → PASS (the rooms
      e2e still reads its three lines).
- [ ] **Step 5: Commit** `feat(mr-web): shared reference space with a local fallback; status view`

### Task 7: Head markers

**Files:**

- Create: `apps/mr-web/src/scene/head-sync.ts`, `apps/mr-web/src/room/head-sender.ts`
- Modify: `apps/mr-web/src/scene/start-scene.ts` (register the system)
- Test: `apps/mr-web/src/room/head-sender.test.ts`, `apps/mr-web/src/scene/room-link.test.ts`,
  `e2e/tests/shared-space.spec.ts`

**Interfaces:**

- `class HeadSender` (pure timing): `constructor(send: (pose: Pose) => void)`;
  `update(pose: Pose, nowMs: number): void` sends when ≥50 ms since the last send and the
  pose changed by more than 1 mm or 0.5°, or when ≥1000 ms since the last send.
- `HeadSyncSystem` (IWSDK `createSystem`): each frame in a session with `link.visible`,
  feeds `world.player.head`'s world pose to `HeadSender`; keeps one marker entity per
  remote connection (a small sphere plus a name label) at its latest pose, shown only when
  `link.visible`; removes markers whose connection left the participants list.
- `RoomLink` drops a head entry when its connection leaves `participants`.

- [ ] **Step 1: Write the failing tests**: `HeadSender` timings (two updates 10 ms apart send
      once; unchanged pose resends after 1000 ms; a 1 mm move after 60 ms sends);
      `RoomLink` removes a head when the participants list no longer has it.
- [ ] **Step 2: Write the e2e test** `shared-space.spec.ts` (local only, like `xr.spec.ts`):
      two users enter the same room (A creates, B picks it from the list), both `enterXR`, both
      status boxes show 「同じ場所にいません」; A `setHeadPosition({ x: 1, y: 1.5, z: -0.5 })`;
      B's status shows `head: <A's name> (1.00, 1.50, -0.50)` (poll). B exits XR (IWER: end the
      active session through the device, add `exitXR(page)` to `e2e/src/xr.ts`) and enters again;
      B's status shows A's head again without a reload.
- [ ] **Step 3: Run** unit tests and `pnpm e2e` → the new tests FAIL.
- [ ] **Step 4: Implement**, then run both → PASS.
- [ ] **Step 5: Commit** `feat(mr-web): head markers for everyone in the room`

### Task 8: The shared test object

**Files:**

- Create: `apps/mr-web/src/scene/test-object.ts`, `apps/mr-web/src/room/item-mover.ts`
- Modify: `apps/mr-web/src/scene/start-scene.ts`, `e2e/tests/shared-space.spec.ts`,
  `e2e/src/xr.ts`
- Test: `apps/mr-web/src/room/item-mover.test.ts`

**Interfaces:**

- `class ItemMover` (pure): `constructor(send, selfId: () => string | null)`;
  `grabbed(pose)` sends `grab`; `moved(pose, nowMs)` sends `move` at most every 50 ms and
  only while the last `item` names self as holder; `released(pose)` sends `release` if self
  holds it; `itemChanged(state): 'follow' | 'mine' | 'refused'` — `'refused'` when self asked
  to grab and the room names someone else.
- `TestObjectSystem`: creates a 0.15 m cube entity with `OneHandGrabbable` and
  `DistanceGrabbable` (read `iwsdk-grab` first) at the room's item pose; hidden unless
  `link.visible`; subscribes to `Grabbed` qualify/disqualify to call `ItemMover`; on
  `'refused'` calls `world.getSystem(GrabSystem).forceRelease(entity)`; when not held by
  self, copies the room's pose.
- `e2e/src/xr.ts` gains `grabWithRightController(page, at: Vec3)`, `moveRightController(page,
  to: Vec3)`, `releaseRightController(page)` using IWER's controller (position and the
  squeeze button, index 1).

- [ ] **Step 1: Write the failing unit tests** for `ItemMover` (no `move` before the room
      names self; throttled moves; `refused` when someone else is holder; `release` only when
      holding).
- [ ] **Step 2: Extend the e2e test**: A grabs the cube at `[0, 1, -1]` with the right
      controller and moves it to `[0.3, 1.2, -0.8]` without releasing; B's status shows
      `object: (0.30, 1.20, -0.80) held by <A>` (poll, tolerance by rounding) before A releases;
      after release B shows `free`.
- [ ] **Step 3: Run** → FAIL.
- [ ] **Step 4: Implement**, then check one-user grabbing in the managed browser with the
      `iwsdk-grab` skill's steps (`xr list-targets`, `xr run-sequence` or the squeeze button) and
      run unit tests and `pnpm e2e` → PASS.
- [ ] **Step 5: Commit** `feat(mr-web): a shared test object anyone can grab`

### Task 9: Status panel on the left hand

**Files:**

- Create: `apps/mr-web/public/ui/status.uikitml`, `apps/mr-web/src/scene/status-panel.ts`
- Modify: `apps/mr-web/src/scene/assets.ts`, `apps/mr-web/src/scene/start-scene.ts`

**Interfaces:**

- `StatusPanelSystem`: loads `status.uikitml` (read `iwsdk-ui` first) as a panel parented to
  `world.player.gripSpaces.left` (about 0.12 m wide, tilted toward the face), and sets its
  text from `statusLines` on every `link` change. It is private: never sent, always shown in
  a session (also while pending).

- [ ] **Step 1: Implement**; there is no unit test (the text comes from `statusLines`,
      already tested).
- [ ] **Step 2: Check** in the managed browser: `iwsdk xr enter`, `iwsdk xr look-at` the left
      controller, `iwsdk browser screenshot`, and `iwsdk ui inspect` shows the state line; no
      console errors.
- [ ] **Step 3: Commit** `feat(mr-web): status panel on the left hand`

### Task 10: Docs, headset checklist, pull request

**Files:**

- Modify: `docs/specs/0001-shared-space.md` (out-of-scope accounts line → "Users sign in
  (spec 0003); a participant is one connection."), `docs/adr/0003-shared-space-via-quest-browser.md`
  (Consequences: the property the client reads for the UUID, to be confirmed on headsets),
  `docs/architecture.md` if a rule's wording changed, `AGENTS.md` layout lines for
  `src/room/` if needed.
- Modify: this plan, appending the headset checklist below with results after the check.

- [ ] **Step 1: Run** `pnpm check && pnpm test && pnpm e2e` → all pass.
- [ ] **Step 2: Commit** the docs, push, open the PR. Deploy order note in the PR: protocol 2
      needs room and mr-web together (Workers Builds deploys both on merge); a client on the old
      page is refused at `hello` until it reloads.
- [ ] **Step 3: Headset check (on site, two Quest 3S, "WebXR experiments" on, same moxia room)**:
  1. Each headset shows its state and UUID; the first alone becomes 「共有空間で位置合わせ済み」.
  2. The second goes 「位置合わせ中」 → aligned, and both show the same UUID.
  3. Each sees the other's marker at the other's real head.
  4. Both point at the cube with a controller: same physical spot.
  5. Moving the cube on one moves it on the other while held.
  6. A headset that enters after the others sees the cube where they do, without a reload.
  7. Exit and re-enter XR: the other's marker is back without a reload.
  8. Record what was read for the UUID (`UUId` or another name) and how long `reset` took. 9. Enter mixed reality on the two headsets a few seconds apart, not at the same moment:
     two headsets entering within one round trip can both align alone with different
     UUIDs until the later one's reset (ADR 0003's rules); the panels show it.
  9. If both stay 「同じ場所にいません」 (NOT CO-LOCATED), IWSDK fell back to `local-floor`:
     Quest may refuse `shared` when it is requested before the first frame (IWSDK probes
     it before `setSession`; the sample asks after the first frame). Plan B: keep
     `local-floor` as IWSDK's reference space, request `shared` on the first XR frame, call
     `renderer.xr.setReferenceSpace(space)`, and start the session's `SharedSpace` with it.
     Done after the first headset check (both stayed NOT CO-LOCATED): the panel's fourth
     line now says whether `shared` was granted and how the request went.
     Tick spec 0001's criteria that passed; ADR 0003 → Accepted if 1–7 pass. 3+3S and three or
     more headsets stay open.
