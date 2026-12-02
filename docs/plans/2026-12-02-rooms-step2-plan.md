# Rooms step 2 (room list, joining, participants) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After sign-in, mr-web shows the room list (create, rename, pick); picking a room
starts the scene joined to that room, and everyone in a room receives the list of who is
in it.

**Architecture:** The Room DO marks a socket as joined after `hello` and broadcasts a
`participants` message to joined sockets on each join and leave. mr-web gets a DOM-free room
connection in `src/room/` and a rooms client in `src/session/`; `App` shows the room list
page instead of 「続ける」 and passes the picked room to the scene. The throwaway wiring view
shows the room's title and participants.

**Tech Stack:** Durable Objects (hibernation WebSocket API), Zod 4, React 19, `@moxia/ui`
(shadcn/ui), Testing Library, Vite+.

**Spec:** `docs/plans/2026-12-02-rooms-design.md` (step 2), spec 0002, ADR 0022.

## Global Constraints

- `participants` is additive: `PROTOCOL_VERSION` stays 1.
- One participant entry per connection (`connectionId`), not per user.
- A room with `title` null is shown as its creation time in the viewer's time zone, e.g.
  「12月2日 14:30」 (`Intl.DateTimeFormat('ja-JP', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })`).
- Rename uses the same `roomTitle` rule as api (`@moxia/protocol`); an invalid title is not sent.
- Changing rooms is a page reload; the IWSDK World starts once per page.
- `src/session/` and `src/room/` have no DOM; pages are React with `@moxia/ui`.
- UI copy is Japanese; no device or library names in names (ADR 0005).
- `pnpm check && pnpm test` passes at the end of every task.

## Review Focus

- A participant whose socket closes without a close frame (headset sleeps): the others get
  an updated list when the runtime reports the close or error (Task 1: `webSocketError`
  handled like close).
- A socket that has not said `hello` is neither listed nor sent `participants` (Task 1).
- The room list request fails (401 / 503 / offline): the page says so and offers retry;
  401 is left to the session, which signs out on its own check (Task 3).
- A rename with an invalid title (empty, too long) is refused in the page before any request,
  and a refused request keeps the old title shown (Task 3).
- Creating a room enters it directly; a failed create stays on the list with a message
  (Task 3).

---

### Task 1: `participants` from the Room DO

**Files:**

- Modify: `packages/protocol/src/messages.ts`, `packages/protocol/src/messages.test.ts`,
  `services/room/src/room.ts`, `services/room/src/room.test.ts`

**Interfaces:**

- Produces (`@moxia/protocol`): server message
  `{ type: 'participants', participants: { connectionId: string; userId: string; name: string }[] }`
  and `type Participant`.
- Room DO attachment: `{ roomId, userId, name, connectionId: string, joined: boolean }`;
  `connectionId` from `crypto.randomUUID()` at upgrade, `joined` set true after a valid `hello`.

- [ ] **Step 1: Failing tests** in `room.test.ts` (helper `hello(ws)` sends hello and
      collects messages):
  - two sockets in one room say hello → the second's messages are `welcome` then
    `participants` with 2 entries; the first also receives that 2-entry list;
  - the first socket closes → the second receives `participants` with 1 entry (its own);
  - a socket that never says hello is not in any list;
  - sockets in another room never receive this room's list.
    And in `messages.test.ts`: `parseServerMessage` accepts a `participants` message and
    refuses one whose entry lacks `connectionId`.
- [ ] **Step 2: Run, expect failure:** `pnpm --filter @moxia/room test`,
      `pnpm --filter @moxia/protocol test` → FAIL.
- [ ] **Step 3: Implement.** In the DO: `participants()` lists joined, open sockets;
      `broadcast()` sends to them; after `welcome`, set `joined` and broadcast; in
      `webSocketClose` and `webSocketError`, broadcast the list without that socket.
- [ ] **Step 4: Run, expect pass**, then `pnpm check && pnpm test`.
- [ ] **Step 5: Commit** `feat(room): broadcast who is in the room`

### Task 2: Rooms client and room connection in mr-web

**Files:**

- Modify: `apps/mr-web/src/session/room-list.ts`, `apps/mr-web/src/session/room-list.test.ts`
- Create: `apps/mr-web/src/room/room-connection.ts`, `apps/mr-web/src/room/room-connection.test.ts`

**Interfaces:**

- Produces (`src/session/room-list.ts`): `createRoom(api, token, fetchFn?): Promise<RoomSummary>`
  (`POST /rooms`) and `renameRoom(api, token, id, title, fetchFn?): Promise<RoomSummary>`
  (`PATCH /rooms/:id`, JSON body), both bearer + `credentials: 'omit'`, throwing
  `room … refused: <status>` like `fetchRooms`.
- Produces (`src/room/room-connection.ts`):
  `class RoomConnection { constructor(opts: { api: string; token: string; roomId: string; fetchFn?: typeof fetch; socket?: (url: string) => WebSocket }); connect(): Promise<void>; onParticipants(listener: (p: Participant[]) => void): () => void; close(): void }`
  — gets a ticket, opens the WebSocket, sends `hello`, resolves `connect()` on `welcome`,
  rejects on error or an unexpected first message, and calls listeners on each
  `participants`. Replaces the wiring view's inline `handshake`.

- [ ] **Step 1: Failing tests:** `createRoom` / `renameRoom` request shape and refusal (as
      `fetchRooms`'s tests); `RoomConnection` with a fake socket: sends hello on open,
      resolves on welcome, delivers a participants list to listeners, rejects when the
      first message is not welcome, `close()` closes the socket.
- [ ] **Step 2: Run, expect failure:** `pnpm --filter @moxia/mr-web test` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, expect pass**, then `pnpm check`.
- [ ] **Step 5: Commit** `feat(mr-web): rooms client and a DOM-free room connection`

### Task 3: The room list page

**Files:**

- Create: `apps/mr-web/src/pages/room-list-page.tsx`, `apps/mr-web/src/pages/room-list-page.test.tsx`,
  `apps/mr-web/src/pages/room-label.ts`, `apps/mr-web/src/pages/room-label.test.ts`
- Modify: `apps/mr-web/src/pages/app.tsx`, `apps/mr-web/src/pages/app.test.tsx`,
  `apps/mr-web/src/main.tsx`; delete `apps/mr-web/src/pages/signed-in-page.tsx`

**Interfaces:**

- Consumes: Task 2's functions.
- Produces:
  - `roomLabel(room: RoomSummary, timeZone?: string): string` — the title, or the
    creation time formatted as in Global Constraints.
  - `interface RoomsApi { list(): Promise<RoomSummary[]>; create(): Promise<RoomSummary>; rename(id: string, title: string): Promise<RoomSummary> }`,
    built in `main.tsx` from the session token and passed to `App` as `rooms`.
  - `App` props: `{ session, rooms: RoomsApi, startScene: (container, room: RoomSummary) => Promise<void> }`.
  - `RoomListPage({ name, rooms, onPick, onSignOut })`: the account name and サインアウト
    at the top, 「新しいルーム」, then each room's label with 「名前を変更」 (inline input
    with 保存 / キャンセル). Picking a room or creating one calls `onPick(room)`.

- [ ] **Step 1: Failing tests:**
  - `roomLabel`: a titled room → its title; untitled, created at
    `Date.UTC(2026, 11, 2, 5, 30)` with `timeZone: 'Asia/Tokyo'` → `12月2日 14:30`;
  - page: lists rooms in the order given, labels as above; 「新しいルーム」 calls
    `create` then `onPick` with the new room; picking a row calls `onPick`; rename with
    「研究室」 calls `rename(id, '研究室')` and shows the new title; rename with an empty or
    81-character title shows a message and does not call `rename`; a failed `list` shows
    「ルームを読み込めませんでした」 and a 「再読み込み」 that calls `list` again; a failed
    `create` shows a message and stays on the list;
  - app: signed in shows the room list (not 「続ける」); picking a room starts the scene
    with that room; signing out from the list calls the session.
- [ ] **Step 2: Run, expect failure:** `pnpm --filter @moxia/mr-web test` → FAIL.
- [ ] **Step 3: Implement.** Remove `SignedInPage` (its name and sign-out move into the list page).
- [ ] **Step 4: Run, expect pass**, then `pnpm check`.
- [ ] **Step 5: Commit** `feat(mr-web): the room list before mixed reality`

### Task 4: The scene joins the picked room

**Files:**

- Modify: `apps/mr-web/src/scene/start-scene.ts`, `apps/mr-web/src/scene/wiring-view.ts`,
  `apps/mr-web/src/pages/scene-page.tsx` (+ its test), `apps/mr-web/src/main.tsx`

**Interfaces:**

- Consumes: `RoomConnection` (Task 2), `roomLabel` (Task 3).
- `startScene(container, token: () => string | null, room: RoomSummary)`; the wiring view
  takes the room, joins it with `RoomConnection`, and shows `room: <label>` and
  `participants: <name>, <name>` (updated on each message). `fetchRooms` is no longer
  used there.
- `ScenePage` shows a small 「ルーム一覧へ」 button that reloads the page.

- [ ] **Step 1: Failing test** in `scene-page.test.tsx`: 「ルーム一覧へ」 calls an injected
      `onLeave` (wired to `location.reload()` in `App`).
- [ ] **Step 2: Run, expect failure.**
- [ ] **Step 3: Implement** the scene and wiring view changes (throwaway view: no test).
- [ ] **Step 4: Run, expect pass**, then `pnpm check && pnpm test`.
- [ ] **Step 5: Commit** `feat(mr-web): the scene joins the picked room`

### Task 5: Hand check, docs, pull request

- [ ] **Step 1: Local hand check** with `pnpm dev`, two accounts in two origins
      (`https://localhost:8081` and `https://<LAN IP>:8081`, which keep separate
      `localStorage`), or two browser profiles:
  - both see the same list; one creates a room, the other reloads and sees it first;
  - rename on one shows on the other after reload; an empty title is refused;
  - both pick the same room → each wiring view lists both names;
  - one picks another room → neither lists the other;
  - one goes back to the list and rejoins → the same id, and the other sees the list update.
- [ ] **Step 2: Docs:** spec 0002 ticks the five criteria named in the design's Goals (with
      the date); the design doc notes step 2 done and anything learned; `docs/architecture.md`
      unchanged unless something moved. Commit `docs: rooms step 2`.
- [ ] **Step 3: Pull request** with the hand check. After merge and the builds: two headsets
      in one room see each other's names, and ADR 0024 stays Accepted.
