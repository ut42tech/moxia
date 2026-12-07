# The operator console Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Operators sign in to `apps/console` with a passkey by redirect (OAuth 2.1 + PKCE), list accounts, invite people by email, and appoint or dismiss operators.

**Architecture:** auth becomes an OAuth 2.1 server (`@better-auth/oauth-provider` + `jwt`) whose login page is account-web's new `/sign-in`. Operators are a role from Better Auth's admin plugin with custom access control; every admin HTTP endpoint is closed and Moxia's own `/api/operator/*` routes check an OAuth access token (or the machine operator token) and then a permission. The console is a static public client on `console.moxia.dev`; its API calls reach auth through a second route on its own host.

**Tech Stack:** Better Auth 1.7.28 (`admin`, `jwt`, `@better-auth/oauth-provider` 1.7.28, `better-auth/oauth2`), Hono, D1, Cloudflare Email Service (`send_email`), React + TanStack Router + shadcn/ui (`packages/ui`), Vitest (Workers pool, happy-dom), Playwright.

**Spec:** `docs/plans/2026-12-08-console-design.md` (approved 2026-12-08). Reused work: branch `feat/eval-prep` (`git show feat/eval-prep:<path>`): `services/auth/src/invite-email.ts` (+ test), the `/api/operator/accounts` query in `services/auth/src/invite-routes.ts`, `apps/console/` scaffold, `apps/console/src/operator/operator-page.tsx`.

## Global Constraints

- Better Auth packages pinned to exactly `1.7.28` (`better-auth`, `@better-auth/passkey`, `@better-auth/oauth-provider`).
- Hosts: console `https://console.moxia.dev` (dev `https://localhost:8790`), auth `https://auth.moxia.dev` (dev `https://localhost:8788`, pages via account-web `https://localhost:8789`).
- Console client id `console`; redirect URI `<console origin>/callback`; `token_endpoint_auth_method: none`; PKCE `S256`; `skip_consent: true`; no `offline_access`, no refresh token.
- Operator API resource (JWT `aud`): `https://console.moxia.dev/api/operator` in production, `https://localhost:8790/api/operator` in development. Access token lifetime 3600 s.
- Permissions: `account: ['list', 'invite']`, `operator: ['appoint', 'dismiss']`. Roles: `operator` (all four), `user` (none). Default role `user`.
- Invite email from `invite@moxia.dev` (binding `EMAIL`, `allowedSenderAddresses: ['invite@moxia.dev']`).
- The console keeps its token in `sessionStorage` only; nothing in `localStorage`, no refresh token.
- Console UI copy is Japanese; repo text English. No device or library names in app/package names (ADR 0005).
- Every task ends with `pnpm check && pnpm test` green for the packages it touches.
- One PR per part (Parts 1–4 below); each is checked by hand before it merges.

## Review Focus

1. **A session cookie left on the auth host after a console sign-in** would let `/device` approve without a passkey. Expected: `/device` still asks. → Task 9 test, Task 12 e2e.
2. **An admin endpoint reachable over HTTP** (impersonate, set role, remove user…). Expected: every `/api/auth/admin/*` answers 404, including endpoints a future plugin version adds. → Task 3 test enumerates the plugin's endpoints.
3. **A token for another audience, an expired token, or a device-flow session token sent to `/api/operator/*`.** Expected: 401. → Task 5 tests.
4. **Dismissing the last operator, or appointing an account without a passkey.** Expected: 409, role unchanged. → Task 6 tests.
5. **The console origin gaining CORS on passkey/session endpoints.** Expected: CORS only on the OAuth token, revocation and metadata endpoints. → Task 4 test.

---

## Part 1 — auth (PR 1)

### Task 1: Confirm the plugin APIs and record them

**Files:**

- Modify: `services/auth/package.json` (add `@better-auth/oauth-provider: 1.7.28`)
- Create: `docs/plans/2026-12-08-console-notes.md`

- [ ] **Step 1:** `pnpm --filter @moxia/auth add @better-auth/oauth-provider@1.7.28`.
- [ ] **Step 2:** From the installed `.d.ts` files (not memory), write into the notes file, one line each with the exact names: `oauthProvider` option names for login page, consent page, scopes, resources (+ per-resource token TTL), trusted/cached clients; how a client with a fixed `client_id` and `skip_consent` is created server-side; the mounted paths of authorize, token, revoke and the metadata documents under `basePath: '/api/auth'`; `verifyAccessTokenRequest` and `requestToResourceInput` signatures in `better-auth/oauth2`; the admin plugin's option names (`ac`, `roles`, `defaultRole`, impersonation switch) and the list of its endpoint paths; how `disabledPaths` matches paths (exact or prefix).
- [ ] **Step 3:** Where a note contradicts the design, keep the design's intent (Global Constraints) and add a "Differs from design" line.
- [ ] **Step 4: Commit** `chore(auth): add oauth-provider; notes on the plugin APIs`.

### Task 2: The permission model

**Files:**

- Create: `services/auth/src/permissions.ts`, `services/auth/src/permissions.test.ts`

**Interfaces — Produces:** `ac`, `roles: { operator, user }`, `type Permission = { account?: ('list'|'invite')[]; operator?: ('appoint'|'dismiss')[] }`, `type Role = 'operator' | 'user'`.

- [ ] **Step 1: Failing test** `operator has every permission; user has none` — `roles.operator.authorize({ account: ['list','invite'], operator: ['appoint','dismiss'] }).success === true`; `roles.user.authorize({ account: ['list'] }).success === false`.
- [ ] **Step 2:** Run `pnpm --filter @moxia/auth test permissions` → FAIL.
- [ ] **Step 3:** Implement with `createAccessControl` from `better-auth/plugins/access`. No Worker imports (the migration generator loads it in Node).
- [ ] **Step 4:** Run → PASS. **Commit** `feat(auth): operator permissions`.

### Task 3: Better Auth options — jwt, OAuth server, admin, closed endpoints, migration

**Files:**

- Modify: `services/auth/src/auth-options.ts`, `services/auth/src/auth.ts` (settings: `consoleOrigin`, `operatorResource`), `services/auth/cloudflare.config.ts` (vars `CONSOLE_ORIGIN`, `OPERATOR_RESOURCE`; second route `console.moxia.dev/api/operator/*`; `EMAIL` binding)
- Create: `services/auth/migrations/<next>.sql` (generated), `services/auth/src/admin-closed.test.ts`
- Modify: `services/auth/src/auth-options.test.ts`

**Interfaces — Produces:** `AuthSettings` gains `consoleOrigin: string`, `operatorResource: string`; `authOptions(...)` includes `jwt()`, `oauthProvider({ loginPage: '/sign-in', consentPage: '/sign-in', scopes: ['openid','profile','email'], resources: [{ identifier: operatorResource, accessTokenTtl: 3600 }], cachedTrustedClients: new Set(['console']) … })`, `admin({ ac, roles, defaultRole: 'user' }, impersonation off)`, and `disabledPaths` containing every admin endpoint path plus the paths the oauth-provider docs say to disable.

- [ ] **Step 1: Failing test** `admin-closed.test.ts`: for each endpoint path of the admin plugin (read from the plugin instance's `endpoints`, mapped to their `path`), `POST`/`GET` `https://auth.moxia.dev/api/auth<path>` with a valid operator's session cookie answers 404. Also: `consentPage` never shows (client has `skip_consent`), asserted later in Task 12.
- [ ] **Step 2:** Run → FAIL (endpoints exist).
- [ ] **Step 3:** Implement the options. `consentPage` points at `/sign-in` only because the plugin requires one; the console client skips it.
- [ ] **Step 4:** `pnpm --filter @moxia/auth db:generate`, then `db:migrate:local`; `pnpm types`.
- [ ] **Step 5:** Run auth tests → PASS (existing passkey, device and invite tests stay green). **Commit** `feat(auth): OAuth server, operator role, admin endpoints closed`.

### Task 4: CORS only on the OAuth endpoints

**Files:**

- Modify: `services/auth/src/index.ts`
- Create: `services/auth/src/oauth-cors.ts`, `services/auth/src/oauth-cors.test.ts`

**Interfaces — Produces:** `oauthCorsPaths: readonly string[]` (token, revoke, the two metadata documents, from Task 1's notes), middleware `oauthCors(env)` allowing `env.CONSOLE_ORIGIN` without credentials.

- [ ] **Step 1: Failing tests:** an `OPTIONS` preflight from `CONSOLE_ORIGIN` to the token path returns `Access-Control-Allow-Origin: <console origin>`; the same preflight to `/api/auth/passkey/generate-authenticate-options` and to `/api/auth/get-session` returns no allow-origin; `allowedOrigins(env)` (Better Auth `trustedOrigins`) does not contain the console origin.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement; register before the existing `cors()`. **Step 4:** PASS. **Commit** `feat(auth): CORS for the console on the OAuth endpoints only`.

### Task 5: Who is calling — the operator middleware

**Files:**

- Create: `services/auth/src/operator-auth.ts`, `services/auth/src/operator-auth.test.ts`
- Create (test helper): `services/auth/src/test-tokens.ts` — signs an access token for a user and resource the way the server does (via the auth instance's own token endpoint with PKCE, or its JWT signer per Task 1's notes).

**Interfaces — Produces:**

```ts
type Principal = { kind: 'machine' } | { kind: 'user'; userId: string };
function operatorAuth(): MiddlewareHandler<{ Bindings: Env; Variables: { principal: Principal } }>;
function requirePermission(permission: Permission): MiddlewareHandler<…>; // machine passes; user via auth.api.userHasPermission
```

- [ ] **Step 1: Failing tests:** valid access token for the operator resource → `user`; operator token → `machine`; no header → 401; token for another `aud` → 401; expired token → 401; a device-flow session token (bearer) → 401; `requirePermission({ account: ['list'] })` → 403 for a `user`-role principal, passes for an operator and for the machine.
- [ ] **Step 2:** FAIL. **Step 3:** Implement: `verifyAccessTokenRequest(requestToResourceInput(c.req.raw), { verifyOptions: { issuer, audience: env.OPERATOR_RESOURCE }, jwksFetch/local JWKS per Task 1 })`; fall back to the existing operator-token comparison only when the bearer value is not a JWT. **Step 4:** PASS. **Commit** `feat(auth): operator API callers are a user with a token, or the machine`.

### Task 6: The operator routes

**Files:**

- Modify: `services/auth/src/invite-routes.ts` → rename to `services/auth/src/operator-routes.ts` (+ test file rename), keeping `/api/invites/:token` in `invite-routes.ts`
- Create: `services/auth/src/invite-email.ts` + test (from `feat/eval-prep`), `services/auth/src/roles.ts` + test

**Interfaces — Produces (HTTP, JSON):**

- `GET /api/operator/me` → `{ userId: string | null, name: string | null, permissions: Permission }` (machine: `userId: null`, all permissions)
- `GET /api/operator/accounts` (`account:list`) → `{ accounts: { userId, name, email, createdAt, state: 'registered'|'invited'|'no-invite', inviteExpiresAt: string|null, role: Role }[] }`
- `POST /api/operator/invites` (`account:invite`) body `{ email, name, sendEmail?: boolean }` → 201 `{ userId, inviteUrl, expiresAt, emailed }`; 409 `has_passkey`; 400
- `PUT /api/operator/accounts/:userId/role` body `{ role: Role }` (`operator:appoint` to set operator, `operator:dismiss` to set user) → 200 `{ userId, role }`; 409 `last_operator`; 409 `not_registered`; 404
- `setRole(db, userId, role)` in `roles.ts` updates through Better Auth's adapter (`internalAdapter.updateUser`), and `operatorCount(db)`.

- [ ] **Step 1: Failing tests** for each route: permission refusals (403 for a `user`), the shapes above, re-invite replaces the link, `sendEmail: true` → `emailed: true` (miniflare logs it), dismissing the only operator → 409 and role unchanged, appointing an account without a passkey → 409, a machine call works without a user.
- [ ] **Step 2:** FAIL. **Step 3:** Implement on `operatorAuth()` + `requirePermission`. **Step 4:** PASS. **Commit** `feat(auth): accounts, invites by email and operator roles`.

### Task 7: Commands — appoint and the console client

**Files:**

- Create: `services/auth/scripts/appoint.ts`, `services/auth/scripts/console-client.ts`; route `PUT /api/operator/oauth-clients/console` (machine only) in `operator-routes.ts` that creates or updates client `console` with the Global Constraints' values and the mode's redirect URI and resource.
- Modify: `services/auth/package.json` (`appoint`, `console-client` scripts, same env handling as `invite`)

- [ ] **Step 1: Failing tests:** the client route is refused for a `user` principal (403) and is idempotent for the machine (two calls → one client, same id `console`).
- [ ] **Step 2–4:** implement, PASS. **Step 5:** run both commands against local dev: `pnpm --filter @moxia/auth console-client` then `pnpm --filter @moxia/auth appoint --email <a local test address>`; expect 200s.
- [ ] **Step 6: Commit** `feat(auth): commands for the console client and the first operator`. Open **PR 1**.

## Part 2 — account-web `/sign-in` (PR 2)

### Task 8: The auth client knows OAuth

**Files:** Modify `apps/account-web/src/lib/auth-client.ts` (add `oauthProviderClient()`), `apps/account-web/package.json` (`@better-auth/oauth-provider@1.7.28`).

- [ ] Fold into Task 9's commit; verify with `pnpm --filter @moxia/account-web build`.

### Task 9: `/sign-in`

**Files:**

- Create: `apps/account-web/src/routes/sign-in.tsx`, `apps/account-web/src/sign-in/sign-in-page.tsx` (+ test), `apps/account-web/src/lib/sign-in.ts`

**Interfaces — Produces:** `interface SignInApi { clientName(query: URLSearchParams): string | null; signIn(): Promise<{ ok: true; redirectTo: string } | { ok: false; message: string }> }` — `signIn` runs the passkey sign-in (the client plugin sends `oauth_query`), takes the redirect the server returns, **signs out**, and only then resolves.

- [ ] **Step 1: Failing tests:** the page names the app (`Moxia コンソール にサインイン`) only when the signed query is present, else says the link is invalid; pressing 「パスキーでサインイン」 calls `signIn`, then navigates to `redirectTo`; sign-out happens before navigation (stub order); a failure shows 「サインインできませんでした」 and 「もう一度試す」.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Commit** `feat(account-web): sign in to Moxia's web apps with a passkey`. Open **PR 2** (hand check: from a local console authorize URL, `/sign-in` returns to the callback with a code; `/device` afterwards still asks for a passkey).

## Part 3 — the console (PR 3)

### Task 10: Scaffold and sign-in

**Files:**

- Create: `apps/console/**` from `feat/eval-prep` (package.json, cloudflare.config.ts, vite.config.ts with `/api/operator` proxy, index.html, router, styles), plus `apps/console/src/lib/session.ts` (+ test), `apps/console/src/routes/callback.tsx`
- Modify: root docs later (Task 13)

**Interfaces — Produces:**

```ts
// session.ts
function beginSignIn(returnTo?: string): Promise<void>; // PKCE S256 verifier+state in sessionStorage, redirect to authorize
function completeSignIn(url: URL): Promise<{ returnTo: string }>; // checks state, exchanges code at the token endpoint (CORS), stores token+expiry
function accessToken(): string | null; // null when missing or expired
function signOut(): Promise<void>; // revoke, clear sessionStorage
```

Config per mode from `import.meta.env`: `VITE_AUTH_ORIGIN`, `VITE_OPERATOR_RESOURCE`, client id `console`.

- [ ] **Step 1: Failing tests** (fetch and location stubbed): `beginSignIn` sends `response_type=code`, `client_id=console`, `code_challenge_method=S256`, `resource=<operator resource>`, a `state`; `completeSignIn` refuses a wrong `state`; stores the token with its expiry; `accessToken()` returns null after expiry; `signOut` posts to revoke and clears storage; nothing written to `localStorage`.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Commit** `feat(console): sign in by redirect with PKCE`.

### Task 11: Pages — accounts, invites, operators

**Files:**

- Create: `apps/console/src/lib/operator-api.ts` (+ test), `apps/console/src/accounts/accounts-page.tsx` (+ test), `apps/console/src/accounts/confirm-card.tsx`, `apps/console/src/not-operator-page.tsx`, `apps/console/src/routes/index.tsx`, `apps/console/src/routes/__root.tsx`

**Interfaces — Produces:** `operatorApi(token)` with `me()`, `accounts()`, `invite({ email, name, sendEmail })`, `setRole(userId, role)` returning `Result<T>` (`unauthorized` → caller starts sign-in again; `forbidden`, `has-passkey`, `last-operator`, `not-registered`, `invalid`, `failed`).

- [ ] **Step 1: Failing tests:** not signed in → `beginSignIn`; `me()` without `account:list` → the not-operator page with 「サインアウト」; accounts list shows name, email, 登録済み / 招待中（…まで） / 招待なし and an 運営者 badge; invite form (defaults to sending email) shows the link, copy, and whether the email went; 「再招待」 fills the form; 「運営者にする」/「運営者から外す」 open a confirmation card and call `setRole` only on confirm; `last-operator` shows 「最後の運営者は外せません」.
- [ ] **Step 2–4:** FAIL → implement (reuse `feat/eval-prep`'s page markup) → PASS. **Commit** `feat(console): accounts, invites and operators`.

### Task 12: End-to-end (local) and dev wiring

**Files:**

- Create: `e2e/src/console.ts` (sign in to the console with the virtual passkey), `e2e/tests/console.spec.ts`
- Modify: root dev (console `:8790` already via `vp run -r dev`), `e2e/src/target.ts` (console origin per target), `e2e/src/users.ts` (appoint via the operator token locally)

- [ ] **Step 1: Tests:** (local) appointed user signs in through `/sign-in` (no consent page), invites `p-<run>@example.test` with email off and sees the link, appoints then dismisses user B (confirmation cards), a non-operator sees the not-operator page and the API answers 403; after a console sign-in, `/device` on the same browser still shows 「パスキーでサインイン」. (production) test account A signs in and reaches the not-operator page; `GET /api/operator/accounts` with its token → 403.
- [ ] **Step 2:** `pnpm e2e` → all green (the existing ten too). **Commit** `test(e2e): the console signs in by redirect; operators invite and appoint`. Open **PR 3** (hand check in the browser).

## Part 4 — docs and production (PR 4)

### Task 13: Docs

**Files:** Create `docs/specs/0012-console.md` (from the design's goals, acceptance criteria = the e2e cases), `docs/adr/0031-console-sign-in-and-operators.md` (OAuth client, operator role via admin access control and closed endpoints, CORS scope, invite email via Email Service, the machine token; closes ADR 0018's "to verify" item and records any "Differs from design" notes); modify `docs/specs/0003-users-and-sign-in.md` (invite email; console), `docs/adr/0018-account-web-on-auth-host.md` (to-verify item checked), `docs/adr/0011-ci-cd.md` (console row), `docs/architecture.md`, `AGENTS.md`, `README.md`.

- [ ] Write; `pnpm check`. **Commit** `docs: the console, its sign-in and operators (spec 0012, ADR 0031)`.

### Task 14: Production

- [ ] DNS: proxied `AAAA console 100::` in `moxia.dev`.
- [ ] Merge. Workers Builds applies auth's migration and deploys auth and account-web; check `/api/health`.
- [ ] `console-client` and `appoint --email <operator's address>` against `https://auth.moxia.dev`, with the operator token from the clipboard (`OPERATOR_TOKEN="$(pbpaste)" pnpm --filter @moxia/auth … --url https://auth.moxia.dev; pbcopy </dev/null`).
- [ ] From `main`: `pnpm --filter @moxia/console build && pnpm --filter @moxia/console run deploy`, then create `moxia-console`'s Workers Builds configuration like account-web's (ADR 0011 row: root `apps/console`, build `pnpm run build`, deploy `pnpm run deploy`, branch `main`).
- [ ] Sign in to the console by hand; `pnpm e2e:prod` (in the background); one invite email by hand to the operator's own address, checked for arrival and spam.
