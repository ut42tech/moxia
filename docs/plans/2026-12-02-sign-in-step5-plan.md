# Sign-in step 5: first deploy and hardware check — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking. Tasks 3, 4 and 7 are outward actions: each step is done
> only after the user says go, one at a time.

**Goal:** moxia runs in production on its three hosts. A Quest headset is signed in by
approving its code with a passkey on a phone, joins the wiring room, and spec 0003's
acceptance criteria that can be checked today are checked. ADR 0012 becomes Accepted.

**Architecture:** Two code changes in `services/auth` come first: Better Auth's rate limiter
is turned on outside development, counts in D1 and keys on `cf-connecting-ip`; and a daily
cron removes expired `verification`, `deviceCode` and `rateLimit` rows. Then each Worker is
deployed by hand with `cf deploy` from this branch, in dependency order, with secrets,
remote migrations and the auth host's DNS placeholder set up in between. After the hardware
check passes and the pull request is merged, Workers Builds is connected (ADR 0011).

**Tech Stack:** Better Auth 1.7.28 (rate limiter, adapter), Cloudflare cron triggers
(`triggers.scheduled`), D1, `cf` 1.0.0-rc.6, Wrangler (single secrets only), Vite+ / Vitest
(Workers pool).

**Spec:** `docs/plans/2026-11-28-sign-in-design.md` ("Step 5: first deploy and hardware"),
spec 0003, ADR 0012, ADR 0016, ADR 0018, ADR 0011.

## Outcome (2026-12-02)

Tasks 1–6 are done; Task 7 was done after the merge in its own pull request. What changed while doing it:

- `pnpm deploy` is pnpm's own command; the package script is `pnpm --filter <package> run deploy`.
- room and agent bind each other's Durable Objects, and Cloudflare refuses a binding to a
  script that does not exist. room gained `--mode bootstrap` (no `AGENT`): room bootstrap,
  agent, room again.
- `cf deploy` refuses a new Worker whose required secrets are unset, so auth's and api's
  secrets went in with their first deploy (`--secrets-file`, a 0600 file deleted right after)
  instead of `wrangler secret put` afterwards.
- Wrangler's own login did not see the account that owns `moxia.dev`; a single secret is
  changed with `cf workers secrets update`. `OPERATOR_TOKEN` was replaced once this way
  because the first value was not saved.
- `AuthService` needed no `exports` entry in auth's config: api's binding reached it in
  production (a bogus bearer got 401, not 503).
- The Mac's resolver kept a negative answer for the new hosts for a while, and one Chrome
  profile showed a certificate error that a private window did not; both were client-side.
- Task 5's checklist passed in full on a Quest 3 and a phone.

## Global Constraints

- Rate limiter, decided with the user on 2026-12-02:
  - `rateLimit.enabled` is `env.ENVIRONMENT !== 'development'`, set explicitly (never
    Better Auth's `isProduction` default, which reads `NODE_ENV`).
  - `rateLimit.storage: 'database'` (D1). Memory counts per isolate; the Rate Limiting
    binding's period is only 10 or 60 seconds.
  - `advanced.ipAddress.ipAddressHeaders: ['cf-connecting-ip']`.
  - `customRules: { '/device': { window: 60, max: 10 } }`. It replaces the device plugin's
    5 per 30 minutes, which one lab IP reaches after about two approvals.
- Cleanup deletes through Better Auth's adapter (`(await auth.$context).adapter.deleteMany`),
  not raw SQL, so the stored date encoding cannot make a `where` silently match nothing.
- Secret values never enter the transcript, the repo or a log. The user sets them with `!`
  commands; `BETTER_AUTH_SECRET` and `TICKET_SECRET` are piped from `openssl rand -base64 32`.
  `OPERATOR_TOKEN` is generated, saved by the user in their password manager first (Cloudflare
  never shows it again, and `pnpm invite --url https://auth.moxia.dev` needs it),
  then set.
- Every outward action (deploy, secret, migration, DNS record, Workers Builds) is its own
  step, announced with the exact command and done only after the user says go.
- Production accounts cannot be deleted yet (spec 0003, out of scope). The user picks the
  addresses for the two test accounts before Task 6.
- Done means `pnpm check && pnpm test` pass and Task 5's checklist is filled in.

## Review Focus

1. Requests with no `cf-connecting-ip` (tests, local tools) must not all share one bucket in
   production and lock each other out. In production Cloudflare always sets it; tests send
   one per simulated client. Test in Task 1.
2. Two clients behind one IP approving several headsets in a row: the eleventh `/device`
   request within a minute gets 429, the first ten do not, and another IP is unaffected.
   Test in Task 1.
3. Cleanup must keep rows that are still live: an open invite's passkey challenge, a device
   code that has not expired, today's rate-limit counters. Test in Task 2.
4. `AuthService` must still be reachable over api's binding after auth's default export
   changes from the Hono app to `{ fetch, scheduled }`. Existing `auth-service` and api
   tests cover it; Task 4 checks it in production (`moxia-api…/health`).
5. The production D1 binding must keep pointing at the same database on every later
   deploy. Task 3 writes its id into the config.

---

### Task 1: Rate limiter in D1, keyed on the client IP

**Files:**

- Modify: `services/auth/src/auth-options.ts` (`AuthSettings`, `authOptions`)
- Modify: `services/auth/src/auth.ts` (`authSettings`)
- Create: `services/auth/migrations/0003_better_auth.sql` (generated)
- Create: `services/auth/src/rate-limit.test.ts`
- Modify: `services/auth/src/auth-options.test.ts`, `scripts/generate-migration.ts` (the new
  setting)

**Interfaces:**

- Produces: `AuthSettings.rateLimit: boolean`; `authSettings(env)` sets it to
  `env.ENVIRONMENT !== 'development'`.

- [x] **Step 1: Write the failing tests** in `rate-limit.test.ts`, calling
      `exports.default.fetch` as `device-flow.test.ts` does, with header
      `cf-connecting-ip`:
  - `the eleventh /device request in a minute from one IP gets 429`: 10 ×
    `GET /api/auth/device?user_code=XXXX-XXXX` from `203.0.113.1` are not 429; the 11th
    is 429.
  - `another IP is not limited by the first`: after the above, `203.0.113.2` is not 429.
  - `counters are kept in D1`: `select count(*) from "rateLimit"` > 0.
  - In `auth-options.test.ts`: production settings give `rateLimit.enabled === true`,
    storage `'database'`, `ipAddressHeaders` `['cf-connecting-ip']`; development settings
    give `enabled === false`.
- [x] **Step 2: Run** `pnpm --filter @moxia/auth test` → the new tests FAIL (no 429, no table).
- [x] **Step 3: Implement.** Add `rateLimit` to `AuthSettings` and the options from Global
      Constraints to `authOptions`. Set it in `authSettings` and in the generator script's
      fixed settings (`true`, so the table is generated).
- [x] **Step 4: Generate the migration.** `pnpm --filter @moxia/auth db:generate` writes
      `0003_better_auth.sql` with `create table "rateLimit"`. Then
      `pnpm --filter @moxia/auth db:migrate:local`.
- [x] **Step 5: Run the whole auth suite.** If an existing test now gets 429 (all its
      requests share one IP bucket), give its helper a distinct `cf-connecting-ip` per
      simulated client (per test user in `device-flow.test.ts`). Do not turn the limiter off
      in tests. Expected: all pass, including the drift test.
- [x] **Step 6: Commit** `feat(auth): rate limit in D1 by client IP; /device 10 per minute`

### Task 2: Daily cleanup of expired rows

**Files:**

- Create: `services/auth/src/cleanup.ts`, `services/auth/src/cleanup.test.ts`
- Modify: `services/auth/src/index.ts` (default export), `services/auth/cloudflare.config.ts`
  (trigger)

**Interfaces:**

- Produces: `removeExpired(env: Env, now: Date): Promise<void>`; auth's default export
  `{ fetch: app.fetch, scheduled }`, with `scheduled` calling `removeExpired(env, new Date())`
  through `ctx.waitUntil`.

- [x] **Step 1: Write the failing test** `removes only expired rows`: insert through
      `(await createAuth(env).$context).adapter.create` one expired and one live row each in
      `verification` (`expiresAt` one minute ago / in an hour), `deviceCode` (same), and
      `rateLimit` (`lastRequest` two days ago / now). Run `removeExpired(env, new Date())`.
      Assert by id that each expired row is gone and each live row is still there. A second
      test, `the cron trigger runs the cleanup`, calls `exports.default.scheduled(…)` with
      `createScheduledController()` from `cloudflare:test` and checks one expired row is gone.
- [x] **Step 2: Run** → FAIL (`removeExpired` not defined).
- [x] **Step 3: Implement** with `adapter.deleteMany`: `verification` and `deviceCode` where
      `expiresAt` `lt` `now`; `rateLimit` where `lastRequest` `lt` `now − 1 day` in
      milliseconds (the window is at most a minute; a day keeps it simple). Add
      `triggers.scheduled({ schedule: '0 18 * * *' })` (03:00 JST) next to the fetch trigger.
- [x] **Step 4: Run** `pnpm check && pnpm test` from the root → PASS (api's tests confirm
      `AuthService` still resolves).
- [x] **Step 5: Commit** `feat(auth): remove expired verification, device code and rate-limit rows daily`

### Task 3: Before the first deploy (read-only, then auth)

- [x] **Step 1: Read-only checks**, no changes: `npx cf whoami`. The login has several
      accounts, and `cf` refuses to pick one non-interactively: export
      `CLOUDFLARE_ACCOUNT_ID` for the account that owns the zone `moxia.dev` (ADR 0023) in
      every shell that runs `cf`, `pnpm … deploy` or `wrangler`. Check the zone is active and
      list its DNS records for `app`, `api`, `auth` (a Custom Domain fails if a record
      exists). Report and stop if anything is already there. (2026-12-02: the zone was
      active and empty, and no `moxia-*` Worker or D1 database existed in any account.)
- [x] **Step 2: Deploy room and agent** (go each): `pnpm --filter @moxia/room build && pnpm --filter @moxia/room deploy`,
      then agent. If the first is refused because the other script does not exist yet,
      deploy the other first; if both refuse, stop and report (a bootstrap step is needed).
      Confirm in the dashboard or API that both Durable Object namespaces use SQLite storage.
- [x] **Step 3: Deploy auth** (go). The D1 database `moxia-auth` is created. Read its id
      (`npx cf d1 list`).
- [x] **Step 4: Pin the database.** Write the id into the production `DB` binding
      (`{ name: 'moxia-auth', id: '<id>' }`) and add the script
      `"db:migrate:remote": "cf d1 migrations apply <id>"` (no `--local` means remote).
      Commit `chore(auth): pin the production D1 database`.
- [x] **Step 5: Secrets for auth** (user runs each with `!`):
  - `openssl rand -base64 32 | npx wrangler secret put BETTER_AUTH_SECRET --name moxia-auth`
  - The user generates `OPERATOR_TOKEN`, saves it, then
    `npx wrangler secret put OPERATOR_TOKEN --name moxia-auth` and pastes it.
- [x] **Step 6: Remote migrations** (go): `pnpm --filter @moxia/auth db:migrate:remote` →
      0001–0003 applied.

### Task 4: Hosts and the rest of the Workers

- [x] **Step 1: DNS placeholder** for the auth host (go): proxied `AAAA auth 100::` in the `moxia.dev` zone
      (ADR 0018), created in the dashboard or with `cf`.
- [x] **Step 2: Check auth:** `curl https://auth.moxia.dev/api/health` → `{"service":"auth","ok":true}`.
- [x] **Step 3: Deploy api** (go), then its secret:
      `openssl rand -base64 32 | npx wrangler secret put TICKET_SECRET --name moxia-api`.
      `curl https://api.moxia.dev/health` shows auth, room and agent reachable.
- [x] **Step 4: Deploy account-web and mr-web** (go each): `pnpm --filter <app> build && pnpm --filter <app> deploy`.
- [x] **Step 5: Check routes:** `https://auth.moxia.dev/device` serves account-web,
      `/api/health` still reaches auth, `https://app.moxia.dev` serves mr-web.

### Task 5: Hardware check

The user picks two addresses (theirs and an alias) and creates both invites:
`OPERATOR_TOKEN=… pnpm --filter @moxia/auth invite --email … --name … --url https://auth.moxia.dev`.

- [x] Each invite link opened on the phone registers a passkey; opening a used link again is refused.
- [x] Inviting the first address again is refused.
- [x] Quest 3 opens `https://app.moxia.dev`: a code and the approval address, no typing on the headset.
- [x] On the phone, `/device`, type the code, the passkey picker shows both accounts, pick A, approve → the headset shows A's name.
- [x] Enter the wiring room: it connects (ticket path in production).
- [x] Close and reopen the Quest Browser: still signed in as A.
- [x] Sign out: a new code; the room no longer connects.
- [x] Approve the new code as B (the picker appears again) → B's name.
- [x] Deny a code → the headset is not signed in and offers a new code.
- [x] Approve three codes in a row from the lab network (two headsets or tabs, sign-out between): no 429.
- [x] Two headsets signed in as the same account show the same user id in the wiring room (if the view shows it; otherwise leave the box open).

Record the results in the pull request description.

### Task 6: Records and merge

**Files:** `docs/specs/0003-users-and-sign-in.md`, `docs/adr/0012-*.md`, `docs/adr/0018-*.md`,
`docs/plans/2026-11-28-sign-in-design.md` (step 5 done), `AGENTS.md` (remote migration and
production invite commands).

- [x] **Step 1:** Tick the spec 0003 boxes that Task 5 checked. These stay open with the
      reason written next to them: the room-list half (the room list does not exist) and
      "same agent" (agents are not built; only the same user id can be checked).
- [x] **Step 2:** ADR 0012: tick the hardware flow and the account picker; Status Accepted.
      "Session lifetimes and refresh" stays open (30 days cannot be seen in one sitting;
      check again on 2027-01-05). ADR 0018: tick the routing item.
- [x] **Step 3:** `pnpm check && pnpm test`, commit `docs: sign-in deployed and checked on hardware; ADR 0012 Accepted`,
      push, open the pull request. The user merges.

### Task 7: Workers Builds (after the merge, separate pull request)

Done on 2026-12-02. The user connected `moxia-room` in the dashboard (GitHub App and build
token); the other five, and room's final settings, were set with `cf builds workers create`
/ `edit` (ADR 0011 lists them). Instead of a no-op push, each Worker was built once from
`main` with `cf builds create <tag> --branch main`: all six succeeded and the health checks
still passed.

- [x] **Step 1:** The user connects each of the six Workers to the repository in the
      dashboard: root directory its package, build command
      `pnpm install --frozen-lockfile && pnpm build`, deploy command its `pnpm deploy`
      (auth: `pnpm db:migrate:remote && pnpm deploy`), watch paths its package plus
      `packages/`.
- [x] **Step 2:** Push a no-op change to `main` (via a pull request) and confirm each Worker
      redeploys and Task 4's health checks still pass.
- [x] **Step 3:** ADR 0011 status: Workers Builds connected. Commit, pull request.
