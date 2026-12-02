# Rooms step 1 (room records and api routes) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rooms become records: `room` owns a D1 database `moxia-room` with a `rooms` table
that only the Room DO writes, and `api` lists, creates and renames rooms and issues tickets
only for rooms that exist.

**Architecture:** `room` gets its own D1 (ADR 0024) with hand-written migrations. The Room
DO gains `create` and `rename` RPC methods and touches `last_active_at` on each accepted
WebSocket. `api` binds the same database as `ROOM_DB`, runs `SELECT` only, and asks the
Room DO for every write. Request and response shapes live in `@moxia/protocol`.

**Tech Stack:** Cloudflare Workers, Durable Objects, D1, Hono 4, Zod 4, Vite+ (Vitest),
`@cloudflare/vitest-plugin`, `cf` CLI.

**Spec:** `docs/plans/2026-12-02-rooms-design.md` (step 1), spec 0002, ADR 0024.

## Global Constraints

- Only the Room DO writes `moxia-room`. `api` code against `ROOM_DB` is `SELECT` only.
- No `DELETE` route for rooms, and no delete method on `RoomRpc`.
- Room ids are lowercase UUIDs, made by `api` with `crypto.randomUUID()`.
- A title is trimmed, 1–80 characters, with no line break (`\n` or `\r`). `title` is null
  until named; the default title is never stored.
- Times are Unix milliseconds (`Date.now()`).
- Every room route requires a signed-in user (`requireUser`).
- Imports are extensionless; workspace packages export source.
- Run Vite+ through pnpm (`pnpm exec vp …`), not a global `vp`.
- `pnpm check && pnpm test` passes at the end of every task.

## Review Focus

- A title that is only spaces, contains a line break, or is 81 characters → 400, nothing
  written (Task 2, Task 4).
- A well-formed UUID that is not in `rooms`, for `PATCH` and for the ticket → 404, not 500,
  and the Room DO is not asked to write (Task 4).
- A `PATCH` body that is not JSON, or has no `title` → 400 (Task 4).
- An old-style room id such as `r1`, `wiring` or an uppercase UUID → 400 on every room
  route (Task 4).
- `api` and `room` in one dev server see the same `moxia-room` database: a room created
  through the Room DO is listed by `GET /rooms` (Task 4 test, Task 6 hand check).

---

### Task 1: Create the production database (outward action)

Ask the user before running this; it creates a Cloudflare resource. It comes first so the
real ID is pinned from the first commit and no placeholder ever reaches `main`.

- [ ] **Step 1: Create `moxia-room`** in the account that owns `moxia.dev`
      (`CLOUDFLARE_ACCOUNT_ID` set as in `AGENTS.md`):

```bash
cf d1 create --name moxia-room
```

Expected: JSON with the new database's `uuid`. Note it as the production ID for Task 3.
(If the flag differs, find it with `cf cli search "create a D1 database"`.)

### Task 2: Room shapes in `@moxia/protocol`

**Files:**

- Create: `packages/protocol/src/rooms.ts`, `packages/protocol/src/rooms.test.ts`
- Modify: `packages/protocol/src/index.ts` (export `./rooms`), `packages/protocol/src/rpc.ts`

**Interfaces:**

- Produces (from `@moxia/protocol`):
  - `roomId: z.ZodString` — lowercase UUID; `isRoomId(s: string): boolean`
  - `roomTitle` — Zod schema: trims, then 1–80 chars, no `\n`/`\r`
  - `renameRoomBody = z.object({ title: roomTitle })`
  - `type RoomSummary = { id: string; title: string | null; createdAt: number; lastActiveAt: number }`
- Produces (from `@moxia/protocol/rpc`):
  - `type NewRoom = { id: string; createdBy: string; createdAt: number }`
  - `RoomRpc` gains `create(room: NewRoom): Promise<void>` and
    `rename(id: string, title: string): Promise<void>`

- [ ] **Step 1: Write the failing tests** in `rooms.test.ts`:

```ts
test('a title is trimmed', () => {
  expect(roomTitle.parse('  研究室ミーティング  ')).toBe('研究室ミーティング');
});
test.each([[''], ['   '], ['a\nb'], ['a\rb'], ['x'.repeat(81)]])('title %j is refused', (t) => {
  expect(roomTitle.safeParse(t).success).toBe(false);
});
test('80 characters is the longest title', () => {
  expect(roomTitle.parse('あ'.repeat(80))).toHaveLength(80);
});
test('room ids are lowercase UUIDs', () => {
  expect(isRoomId(crypto.randomUUID())).toBe(true);
  for (const bad of ['r1', 'wiring', crypto.randomUUID().toUpperCase(), ''])
    expect(isRoomId(bad)).toBe(false);
});
```

- [ ] **Step 2: Run, expect failure:** `pnpm --filter @moxia/protocol test` → FAIL (module
      not found).
- [ ] **Step 3: Implement** `rooms.ts` with the interfaces above; add the RPC types to
      `rpc.ts` next to `RoomRpc`.
- [ ] **Step 4: Run, expect pass:** `pnpm --filter @moxia/protocol test` → PASS. (`pnpm check`
      fails until Task 3 implements the new `RoomRpc` methods; that is expected here.)
- [ ] **Step 5: Commit** `feat(protocol): room ids, titles and the room RPC contract`

### Task 3: `room` owns `moxia-room`; the Room DO writes it

**Files:**

- Create: `services/room/database.ts`, `services/room/migrations/0001_rooms.sql`,
  `services/room/src/room-record.ts`, `services/room/src/room-record.test.ts`,
  `services/room/test/apply-migrations.ts`, `services/room/test/env.d.ts`
- Modify: `services/room/cloudflare.config.ts`, `services/room/vitest.config.ts`,
  `services/room/package.json`, `services/room/src/room.ts`, `services/room/src/room.test.ts`

**Interfaces:**

- Consumes: `NewRoom`, `RoomRpc` (Task 2).
- Produces:
  - `services/room/database.ts`: `export const ROOM_DATABASE = { name: 'moxia-room',
    localId: '00000000-0000-4000-8000-00000000b0b0', productionId: '<Task 1 uuid>' } as const`
    — imported by both `room`'s and `api`'s `cloudflare.config.ts` (one source for the ID).
  - Binding `DB` in `room` (`bindings.d1({ name, id: dev ? localId : productionId })`).
  - `class RoomRecord { constructor(db: D1Database); create(room: NewRoom): Promise<void>;
    rename(id: string, title: string): Promise<void>; touch(id: string, at: number): Promise<void> }`
  - `Room.create(room)`, `Room.rename(id, title)`: delegate to `RoomRecord`.
  - Scripts: `db:migrate:local` =
    `cf d1 migrations apply 00000000-0000-4000-8000-00000000b0b0 --local --mode development --persist-to ../api/.cloudflare/state`
    (room runs inside api's dev server, whose state is there); `db:migrate:remote` =
    `cf d1 migrations apply <productionId>`.

Migration `0001_rooms.sql`:

```sql
CREATE TABLE rooms (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_active_at INTEGER NOT NULL
);
CREATE INDEX rooms_last_active_at ON rooms (last_active_at DESC);
```

- [ ] **Step 1: Test setup.** Copy `services/auth`'s pattern: `vitest.config.ts` reads
      `migrations/` into `TEST_MIGRATIONS`; `test/apply-migrations.ts` applies them to
      `env.DB`; `test/env.d.ts` declares `TEST_MIGRATIONS`.
- [ ] **Step 2: Write the failing tests** in `room-record.test.ts` (direct, against `env.DB`):
  - `create` inserts a row with `title` null and `last_active_at` equal to `createdAt`;
  - `create` with an existing id rejects (primary key) and leaves the first row unchanged;
  - `rename` sets `title`; `touch` sets `last_active_at` and nothing else.

  And in `room.test.ts`:
  - `exports.Room.getByName(id).create({ id, createdBy: 'u1', createdAt: 1 })` then
    `.rename(id, '研究室')` leaves the row `{ title: '研究室', created_by: 'u1' }`;
  - accepting a WebSocket for an existing room raises its `last_active_at` above
    `createdAt` (connect helper's `x-room-id` set to that id);
  - existing tests switch their ids from `r1` to `crypto.randomUUID()` values.

- [ ] **Step 3: Run, expect failure:** `pnpm --filter @moxia/room test` → FAIL.
- [ ] **Step 4: Implement** `database.ts`, the config binding, the migration, `RoomRecord`
      (prepared statements; `rename` and `touch` are `UPDATE … WHERE id = ?`), the two RPC
      methods, and in `fetch` a `touch(user.roomId, Date.now())` after `acceptWebSocket`.
      Add the scripts to `package.json`. Run `pnpm types`.
- [ ] **Step 5: Run, expect pass:** `pnpm --filter @moxia/room test` → PASS; `pnpm check` → PASS.
- [ ] **Step 6: Commit** `feat(room): moxia-room database and the rooms table, written by the Room DO`

### Task 4: `api` lists, creates and renames rooms

**Files:**

- Create: `services/api/src/room-list.ts`, `services/api/test/apply-migrations.ts`,
  `services/api/test/env.d.ts`
- Modify: `services/api/cloudflare.config.ts`, `services/api/vitest.config.ts`,
  `services/api/test/workers.ts`, `services/api/src/rooms.ts`, `services/api/test/api.test.ts`,
  `services/api/src/stubs.ts` (type only)

**Interfaces:**

- Consumes: `ROOM_DATABASE` (Task 3), `isRoomId`, `renameRoomBody`, `RoomSummary`, `RoomRpc` (Task 2).
- Produces:
  - Binding `ROOM_DB` in `api`: `bindings.d1({ name: ROOM_DATABASE.name, id: dev ? localId : productionId })`.
  - `room-list.ts`: `listRooms(db: D1Database): Promise<RoomSummary[]>` (newest
    `last_active_at` first) and `findRoom(db: D1Database, id: string): Promise<RoomSummary | null>`.
  - Routes (all `requireUser`):
    - `GET /rooms` → 200 `{ rooms: RoomSummary[] }`
    - `POST /rooms` → 201 `{ room: RoomSummary }` (id from `crypto.randomUUID()`,
      `createdBy` the session user's id; calls `roomStub(env, id).create(…)`, then reads the row back)
    - `PATCH /rooms/:roomId` body `{ title }` → 200 `{ room: RoomSummary }`; 400 bad body;
      404 unknown room (checked with `findRoom` before `rename`)
    - `POST /rooms/:roomId/ticket` → as today, plus 404 for an unknown room
    - `ROOM_ID` check becomes `isRoomId` → 400 for anything else
- Test harness: `boundWorkers()` maps a built `{ type: 'd1', id }` binding to Miniflare's
  `d1Databases: { [name]: id }`, so the bound `room` Worker and `api` share one database by
  ID. `vitest.config.ts` reads `../room/migrations` into `TEST_MIGRATIONS`, applied to
  `env.ROOM_DB` by `test/apply-migrations.ts`.

- [ ] **Step 1: Test harness** as above. Confirm sharing first with one test: create a room with
      `POST /rooms` (which writes through the bound Room DO) and find it with
      `env.ROOM_DB.prepare('SELECT id FROM rooms').all()`. If Miniflare does not share by ID
      across Workers, stop and report; ADR 0024's local-development consequence depends on it.
- [ ] **Step 2: Write the failing tests** in `api.test.ts` (fake auth as today; a helper
      `createRoom()` that calls `POST /rooms` and returns the room):
  - `POST /rooms` → 201, `title` null, `id` a room id, `createdAt === lastActiveAt`;
  - `GET /rooms` lists two created rooms, the newest activity first; after a ticket and a
    connect to the older one, it comes first;
  - `PATCH` with `{ title: '  研究室  ' }` → 200, `title: '研究室'`; `GET /rooms` shows it;
  - `PATCH` with `{ title: ' ' }`, `{ title: 'a\nb' }`, `{ title: 'x'.repeat(81) }`, `{}`,
    and the body `not json` → 400, title unchanged;
  - `PATCH` and `POST …/ticket` for a fresh `crypto.randomUUID()` → 404, and no row appears;
  - `r1`, `wiring` and an uppercase UUID → 400 on `PATCH`, ticket and connect;
  - `DELETE /rooms/:id` → 404, the room still listed;
  - every room route without a bearer token → 401;
  - existing ticket and connect tests switch to created rooms' ids.
- [ ] **Step 3: Run, expect failure:** `pnpm --filter @moxia/api test` → FAIL.
- [ ] **Step 4: Implement** `room-list.ts`, the binding (`pnpm types`), and the routes in
      `rooms.ts`. Parse the `PATCH` body with `renameRoomBody.safeParse` after a guarded
      `c.req.json()`.
- [ ] **Step 5: Run, expect pass:** `pnpm --filter @moxia/api test` → PASS; `pnpm check` → PASS.
- [ ] **Step 6: Commit** `feat(api): list, create and rename rooms; tickets only for known rooms`

### Task 5: The wiring view joins an existing room

The throwaway wiring view joins `wiring`, which is no longer a room id. Until step 2's room
list, it joins the most recently active room, or says there is none. It creates nothing.

**Files:**

- Modify: `apps/mr-web/src/scene/wiring-view.ts`
- Create: `apps/mr-web/src/session/room-list.ts`, `apps/mr-web/src/session/room-list.test.ts`

**Interfaces:**

- Consumes: `GET /rooms` (Task 4), `RoomSummary` (Task 2), `fetchRoomTicket` (exists).
- Produces: `fetchRooms(api: string, token: string, fetchFn?: typeof fetch): Promise<RoomSummary[]>`
  (bearer, `credentials: 'omit'`, throws on non-2xx, as `fetchRoomTicket` does). Step 2 reuses it.

- [ ] **Step 1: Failing test** in `room-list.test.ts`: with a fake `fetchFn`, `fetchRooms`
      sends `GET {api}/rooms` with `Authorization: Bearer t` and returns the `rooms` array;
      a 401 rejects.
- [ ] **Step 2: Run, expect failure:** `pnpm --filter @moxia/mr-web test` → FAIL.
- [ ] **Step 3: Implement** `fetchRooms`; in `wiring-view.ts`, `handshake` takes the first
      room from `fetchRooms`, or resolves `no room yet` when the list is empty, and joins it
      by its id.
- [ ] **Step 4: Run, expect pass:** `pnpm check && pnpm test` → PASS.
- [ ] **Step 5: Commit** `feat(mr-web): the wiring view joins the most recent room`

### Task 6: Docs, local check, production

**Files:**

- Modify: `AGENTS.md` (Commands: `pnpm --filter @moxia/room db:migrate:local` before the
  first `pnpm dev` and after pulling a room migration; `db:migrate:remote` before deploying
  code that needs it), `docs/plans/2026-12-02-rooms-design.md` (step 1 done, with anything
  learned), `docs/adr/0024-d1-per-writing-service.md` (local sharing confirmed)

- [ ] **Step 1: Local hand check.** `pnpm --filter @moxia/room db:migrate:local`, then
      `pnpm dev`. With a signed-in token from mr-web's localStorage (`TOKEN`):

```bash
curl -sk -X POST https://localhost:8787/rooms -H "Authorization: Bearer $TOKEN"          # 201, title null
curl -sk https://localhost:8787/rooms -H "Authorization: Bearer $TOKEN"                   # lists it
curl -sk -X PATCH https://localhost:8787/rooms/<id> -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"title":"テスト"}'                             # 200
curl -sk -o /dev/null -w '%{http_code}\n' -X DELETE https://localhost:8787/rooms/<id> \
  -H "Authorization: Bearer $TOKEN"                                                        # 404
```

      Then open mr-web: the wiring view's `room hello` line shows `welcome from room <id>`.

- [ ] **Step 2: Docs** as listed; `pnpm check && pnpm test` → PASS; commit
      `docs: rooms step 1 commands and findings`.
- [ ] **Step 3: Production migration (outward action, ask first):**
      `pnpm --filter @moxia/room db:migrate:remote` → `0001_rooms.sql` applied. Must happen
      before merge: merging deploys `room` and `api` through Workers Builds.
- [ ] **Step 4: Pull request** with the hand check in its description. After merge and the
      builds, repeat Step 1's `curl` against `https://api.moxia.dev` and open
      `https://app.moxia.dev`; then mark ADR 0024 Accepted in a follow-up commit.
