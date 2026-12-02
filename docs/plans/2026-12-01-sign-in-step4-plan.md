# Sign-in step 4: api session checks and room tickets — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking.

**Goal:** Only a signed-in user can open a room's WebSocket. `mr-web` asks `api` for a
one-minute ticket with its bearer token, opens the WebSocket with `?ticket=…`, and the Room
DO learns the user's id and display name from `api`.

**Architecture:** `auth` gains a named `WorkerEntrypoint`, `AuthService`, whose
`sessionUser(token)` runs Better Auth's `getSession` and returns only `{ id, name }` (the
email address never leaves `auth`). `api`'s `AUTH` binding points at it. `api` checks the
bearer token with it, signs tickets with HMAC-SHA-256 and `TICKET_SECRET`, and checks the
ticket before routing the upgrade to the Room DO with the user in headers.

**Tech Stack:** Cloudflare Workers RPC (`WorkerEntrypoint`, `bindings.worker({ exportName })`),
Better Auth 1.7.28 (bearer plugin), Hono 4.13.23, Web Crypto (`crypto.subtle`), Vite+ /
Vitest (Workers pool).

**Spec:** `docs/plans/2026-11-28-sign-in-design.md` ("Room tickets (step 4)"), spec 0003,
ADR 0012 ("How the other services check a user").

## Global Constraints

- The session token never goes in a URL, a log or an error message. The ticket is the only
  credential in a URL.
- `AuthService.sessionUser` returns exactly `{ id, name }` or `null`. No other field crosses
  the binding (spec 0003: the address stays in `auth`).
- Ticket: claims `{ userId, name, roomId, exp }`, `exp` = issue time + 60 seconds (epoch
  seconds). Wire form `<payload>.<signature>`, both base64url without padding; the payload is
  the UTF-8 bytes of the JSON claims (names are Japanese: never `btoa` a string). Signature
  is HMAC-SHA-256 over the payload part, checked with `crypto.subtle.verify`.
- A ticket may be used more than once before it expires (design doc, "my call").
- `TICKET_SECRET` is a secret (`bindings.secret()`), 32+ characters; `api` refuses to issue or
  check tickets without it, the way `authOptions` refuses a short `BETTER_AUTH_SECRET`.
- No result from `sessionUser` → 401. `sessionUser` throwing (auth unreachable) → 503, so a
  client does not throw away a good token during an outage _(my call; DeviceSession already
  tells the two apart)_.
- The user travels to the Room DO in headers `x-user-id` and `x-user-name`; the name is
  `encodeURIComponent`-encoded (header values must be ByteStrings).
- No new protocol message: `welcome` is unchanged, `PROTOCOL_VERSION` stays 1.
- No Cloudflare resource is created and nothing is deployed (step 5).
- Done means `pnpm check && pnpm test` pass from the repo root and the manual check in Task 5
  passes.

## Review Focus

1. A malformed ticket (no dot, bad base64, bad JSON, wrong shape, empty string) → 401, never
   500 and never 101. Test in Task 2 (`verifyTicket` returns `null`) and Task 3 (route).
2. A valid ticket for another room, a tampered payload with the old signature, an expired
   ticket → 401. Tests in Task 2 and Task 3.
3. A Japanese display name goes through ticket → connect → Room intact. Tests in Task 2
   (round trip) and Task 3 (Room's attachment, read with `runInDurableObject`).
4. A browser's preflight for `POST /rooms/:roomId/ticket` with `Authorization` from an
   allowed origin passes. Test in Task 3.
5. Auth down while a client asks for a ticket → 503, not 401. Test in Task 3.

---

### Task 1: `AuthService.sessionUser` in auth

**Files:**

- Create: `services/auth/src/auth-service.ts`, `services/auth/src/auth-service.test.ts`
- Modify: `services/auth/src/index.ts` (re-export `AuthService`), `packages/protocol/src/rpc.ts`

**Interfaces:**

- Produces in `@moxia/protocol/rpc`:
  ```ts
  /** A signed-in user as other services know them: no email address (spec 0003). */
  export type SessionUser = { id: string; name: string };
  export interface AuthRpc {
    ping(): Promise<'pong'>;
    /** The session's user, or null when the token is not a live session. */
    sessionUser(token: string): Promise<SessionUser | null>;
  }
  ```
- Produces: `export class AuthService extends WorkerEntrypoint<Env> implements AuthRpc` in
  `services/auth/src/auth-service.ts`, exported by name from `src/index.ts` next to the
  default Hono export.

- [ ] **Step 1: Write the failing tests** in `auth-service.test.ts`. Create the user and
      session as `device-flow.test.ts`'s `signedInAs` does (`internalAdapter.createSession`), and
      call `exports.AuthService.sessionUser(token)` (from `cloudflare:workers`):
  - `returns only the id and name for a live session` →
    `expect(await sessionUser(token)).toEqual({ id: userId, name: '上原 テスト' })` (strict:
    no `email` key).
  - `returns null after sign-out` (POST `/api/auth/sign-out` with the bearer token first).
  - `returns null for a token that is not a session` → `'not-a-token'` and `''`.
  - `ping answers pong`.
- [ ] **Step 2: Run** `pnpm --filter @moxia/auth test` — Expected: FAIL (no `AuthService`).
- [ ] **Step 3: Implement.** `sessionUser` calls
      `createAuth(this.env).api.getSession({ headers: new Headers({ Authorization: \`Bearer ${token}\` }) })`and maps the result to`{ id, name }`; return `null`for an empty token without calling
  Better Auth. Add the types above to`rpc.ts`.
- [ ] **Step 4: Run** `pnpm --filter @moxia/auth test` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat(auth): AuthService entrypoint that resolves a session to id and name`

### Task 2: Tickets (pure functions)

**Files:**

- Create: `services/api/src/tickets.ts`, `services/api/src/tickets.test.ts`

**Interfaces:**

- Produces:

  ```ts
  export const TICKET_TTL_SECONDS = 60;
  export type TicketClaims = { userId: string; name: string; roomId: string; exp: number };
  /** Throws when the secret is missing or shorter than 32 characters. */
  export function issueTicket(
    secret: string,
    user: SessionUser,
    roomId: string,
    nowSeconds: number,
  ): Promise<string>;
  /** The claims, or null when the ticket is malformed, forged, expired or for another room. */
  export function verifyTicket(
    secret: string,
    ticket: string,
    roomId: string,
    nowSeconds: number,
  ): Promise<TicketClaims | null>;
  ```

  (`SessionUser` from `@moxia/protocol/rpc`.)

- [ ] **Step 1: Write the failing tests** (secret `'s'.repeat(32)`, `now = 1_000_000`):
  - round trip with name `'上原拓也'` → claims `{ userId: 'u1', name: '上原拓也', roomId: 'r1', exp: now + 60 }`.
  - valid at `now + 60`, `null` at `now + 61`.
  - `null` for room `'r2'`; for a ticket signed with another 32-character secret; for a
    payload changed by one character with the old signature.
  - `test.each` of malformed tickets → `null`: `''`, `'abc'` (no dot), `'!!!.!!!'`,
    `'<base64url of "not json">.<valid sig of it>'`, `'<base64url of {"userId":1}>.<valid sig of it>'`.
  - `issueTicket` and `verifyTicket` reject a secret of 31 characters and `undefined`.
- [ ] **Step 2: Run** `pnpm --filter @moxia/api test -- tickets` — Expected: FAIL.
- [ ] **Step 3: Implement.** Import the key with `crypto.subtle.importKey('raw', …, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])`. Validate the decoded claims' shape (strings, integer `exp`); any decode or parse error returns `null`.
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit** — `feat(api): sign and check one-minute room tickets`

### Task 3: api routes, binding and Room

**Files:**

- Modify: `services/api/cloudflare.config.ts`, `services/api/vitest.config.ts`,
  `services/api/src/stubs.ts`, `services/api/src/health.ts`, `services/api/src/rooms.ts`,
  `services/api/test/api.test.ts`, `services/room/src/room.ts`, `services/room/src/room.test.ts`
- Create: `services/api/src/session.ts`

**Interfaces:**

- Consumes: `AuthRpc`, `SessionUser` (Task 1); `issueTicket`, `verifyTicket` (Task 2).
- Produces:
  - `authStub(env: Env): AuthRpc` in `stubs.ts` (cast like `agentStub`).
  - `requireUser` in `session.ts`: Hono middleware for `{ Bindings: Env; Variables: { user: SessionUser } }`. Reads `Authorization: Bearer <token>`; missing → 401, `sessionUser` null → 401, throws → 503 `'auth unavailable'`; otherwise `c.set('user', …)`.
  - `POST /rooms/:roomId/ticket` (behind `requireUser`) → `200 { ticket: string }`.
  - `GET /rooms/:roomId/connect?ticket=…` → 401 without a valid ticket for this room, checked after the room-id, upgrade and origin checks and before reaching the room; then sets `x-room-id`, `x-user-id`, `x-user-name` (encoded) on the forwarded request.
  - Room attachment: `{ roomId: string; userId: string; name: string }` (name decoded). Room answers 400 `'missing user'` to an upgrade without `x-user-id`.

- [ ] **Step 1: Wire the binding.** In api's `cloudflare.config.ts`:
      `AUTH: bindings.worker({ worker: 'moxia-auth', exportName: 'AuthService' })` and
      `TICKET_SECRET: bindings.secret()`. In `vitest.config.ts` add
      `miniflare.bindings.TICKET_SECRET: 'test-ticket-secret-not-used-anywhere-else'`. Run
      `pnpm types`. `/health` in development now calls `authStub(env).ping()` (a fetch on the
      binding would reach `AuthService`, not the Hono app).
- [ ] **Step 2: Write the failing tests.** In `api.test.ts`, pass a fake auth per test as
      `{ ...env, AUTH: fakeAuth }`, where `fakeAuth.sessionUser('good')` returns
      `{ id: 'u1', name: '上原拓也' }`, anything else `null`, and a second fake throws. (The bound
      auth Worker in tests has no D1 or secret, so tests other than `/health` must not reach it.)
  - ticket: no `Authorization` → 401; `Bearer bad` → 401; throwing auth → 503; `Bearer good`
    → 200 with a ticket that `verifyTicket` accepts for `r1`; bad room id → 400.
  - preflight: `OPTIONS /rooms/r1/ticket` with `Origin: allowed`,
    `Access-Control-Request-Method: POST`, `Access-Control-Request-Headers: authorization` →
    `access-control-allow-origin` is `allowed` and allow-headers includes `authorization`.
  - connect: no ticket → 401; ticket for `r2` → 401; expired ticket (issued with
    `now - 61`) → 401; `'garbage'` → 401; none of these is 101.
  - Update the two existing upgrade tests ("without an Origin header", "reaches the room")
    to carry a valid ticket; keep their expectations.
  - In `room.test.ts`: `connect()` sends `x-user-id: u1` and
    `x-user-name: encodeURIComponent('上原拓也')`; a new test reads the socket's attachment
    with `runInDurableObject` and expects `{ roomId: 'r1', userId: 'u1', name: '上原拓也' }`;
    an upgrade without `x-user-id` → 400.
- [ ] **Step 3: Run** `pnpm --filter @moxia/api test && pnpm --filter @moxia/room test` — Expected: the new tests FAIL.
- [ ] **Step 4: Implement** `session.ts`, the two routes in `rooms.ts` (ticket time from
      `Math.floor(Date.now() / 1000)`), and Room's header check and attachment. Update the
      comment in `rooms.ts`: the ticket now covers clients without an Origin.
- [ ] **Step 5: Run** the same command — Expected: PASS.
- [ ] **Step 6: Commit** — `feat(api): room WebSocket only with a ticket from a signed-in user`

### Task 4: mr-web's wiring view joins with a ticket

**Files:**

- Create: `apps/mr-web/src/session/room-ticket.ts`, `apps/mr-web/src/session/room-ticket.test.ts`
- Modify: `apps/mr-web/src/scene/wiring-view.ts`, `apps/mr-web/src/scene/start-scene.ts`,
  `apps/mr-web/src/main.tsx`

**Interfaces:**

- Produces: `fetchRoomTicket(api: string, token: string, roomId: string, fetchFn = fetch): Promise<string>` — `POST ${api}/rooms/${roomId}/ticket` with `Authorization: Bearer`, `credentials: 'omit'`; throws `Error('ticket refused: <status>')` on a non-200 (never with the token in the message).
- Changes: `startScene(container, token: () => string | null)`; `showWiring(token)`;
  `main.tsx` passes `(c) => startScene(c, () => session.token())` to `App`.

- [ ] **Step 1: Write the failing tests** with a fake `fetchFn`: sends the method, URL,
      `Authorization` header and `credentials: 'omit'`, returns the ticket; on 401 throws an
      error whose message contains `401` and not the token.
- [ ] **Step 2: Run** `pnpm --filter @moxia/mr-web test -- room-ticket` — Expected: FAIL.
- [ ] **Step 3: Implement** it, then make the wiring view's handshake get a ticket for room
      `wiring` and open `…/rooms/wiring/connect?ticket=${encodeURIComponent(ticket)}`. No token:
      the line shows `✗ room hello: not signed in`.
- [ ] **Step 4: Run** `pnpm --filter @moxia/mr-web test` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat(mr-web): join the wiring room with a ticket`

### Task 5: Docs and manual check

**Files:**

- Modify: `AGENTS.md` (Commands), `docs/adr/0012-auth-service-passkeys-device-flow.md`,
  `docs/architecture.md`, `docs/specs/0003-users-and-sign-in.md`,
  `docs/plans/2026-11-28-sign-in-design.md`

- [ ] **Step 1: Docs.**
  - AGENTS.md: api needs `TICKET_SECRET` (32+ characters) in `services/api/.dev.vars`.
  - ADR 0012 "How the other services check a user": `api` calls `auth`'s `AuthService`
    entrypoint, whose `sessionUser` runs `getSession` and returns only id and name; null →
    401, unreachable → 503.
  - architecture.md: the arrow label "service binding: check session" names `AuthService`.
  - Spec 0003: leave the criterion "Without a valid session, the room list API and a room's
    WebSocket refuse the request" unticked (the room list does not exist yet) and add a note
    that the WebSocket half is done.
  - Design doc step 5: `TICKET_SECRET` must be created before the first deploy.
- [ ] **Step 2: Verify** `pnpm check && pnpm test` from the repo root — Expected: all pass.
- [ ] **Step 3: Manual check.** With `TICKET_SECRET` in `services/api/.dev.vars`, run
      `pnpm dev`, sign mr-web in on `https://localhost:8081` as in step 3, press 「続ける」: the
      wiring view shows `✓ room hello: welcome from room wiring`. Sign out, clear nothing else,
      reload: sign-in screen only. `curl -k -i -H 'Upgrade: websocket'
  https://localhost:8787/rooms/wiring/connect` → 401.
- [ ] **Step 4: Commit** — `docs: api checks sessions through AuthService; room tickets`
