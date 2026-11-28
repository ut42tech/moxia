# Sign-in step 2: invites and `account-web` — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking.

**Goal:** An operator creates an account with a command and gets an invite link. Opening the
link in `apps/account-web` registers the account's first passkey. Without a valid, unused
invite, no passkey can be registered.

**Architecture:** `services/auth` moves under `/api/*`. It gains an `invite` table (hand-written
migration) behind an `InviteStore` class. Better Auth's passkey plugin registers without a
session: `resolveUser` and `afterVerification` accept only an open invite, and
`afterVerification` uses it up with one conditional write. A bearer-protected operator route
creates the user and the invite, and a package script calls it. `apps/account-web` is a static
React app on the auth host. In development its Vite server proxies `/api` to `auth`, so it is
same-origin, as it will be in production.

**Tech Stack:** Better Auth 1.7.28 (passkey plugin and its client), Cloudflare D1, Hono, React
19.3, Tailwind CSS 4.3, shadcn/ui (shadcn 4.23), TanStack Router 1.170, Vite+ / Vitest
(Workers pool for `auth`, happy-dom with Testing Library for `account-web`), `cf` CLI.

**Spec:** `docs/plans/2026-11-28-sign-in-design.md` (step 2 and "Invites"), spec 0003, ADR 0012,
0018, 0019.

## Global Constraints

- Exact dependency versions (no `^`), as everywhere else in the repo. The versions to use as of
  2026-11-28: `react` / `react-dom` 19.3.1, `@types/react` 19.3.3, `@types/react-dom` 19.3.0,
  `@vitejs/plugin-react` 6.3.0, `tailwindcss` / `@tailwindcss/vite` 4.3.5,
  `@tanstack/react-router` 1.170.46, `@tanstack/router-plugin` 1.169.0, `shadcn` 4.23.1,
  `happy-dom` 21.0.4, `@testing-library/react` 16.3.3, `@testing-library/user-event` 14.6.13.
  `better-auth` and `@better-auth/passkey` stay at 1.7.28.
- Every `auth` endpoint is under `/api/` (ADR 0018). Better Auth keeps `/api/auth`.
- Invite links are `<BETTER_AUTH_URL>/invite/<token>`, built from the var and never from the
  request host. In development that is `https://localhost:8789`, account-web's dev server, not
  auth's `:8788`.
- Invites last 7 days. The `invite` table stores only the SHA-256 of the token, and the token is
  32 random bytes in base64url. Better Auth's passkey challenge row holds the raw token until
  its ceremony is verified; expired verification rows are cleaned up later (step 5's plan). There is one invite row per user. A new invite replaces the user's previous one.
- Addresses are trimmed and lowercased before they are looked up or stored.
- No password, no email sent, `emailVerified` stays false.
- No Cloudflare resource is created and nothing is deployed. Config changes for production
  (routes) are written but not applied (step 5).
- No secret in the repo. `OPERATOR_TOKEN` (32+ characters) comes from `services/auth/.dev.vars`
  locally and from the test config in tests, like `BETTER_AUTH_SECRET`.
- account-web's UI text is in Japanese (`<html lang="ja">`) _(my call: the people who open
  invite links are Japanese speakers; the code and docs stay in English)_.
- Done means `pnpm check && pnpm test` pass from the repo root, and the manual check in Task 7
  passes.

## Choices this plan makes

These are not in the design, or they settle a conflict in it. Each can be changed in review.

- **User and invite are written separately, and re-running the command is safe.** The design
  says "creates the user and an invite in one batch" and also "writes through Better Auth's
  internal adapter". Both cannot hold, because the adapter cannot join a D1 `batch()`. The user
  is created or updated through `internalAdapter`, so Better Auth's id and date formats are
  used. The invite is then one upsert on `invite.userId` (UNIQUE). If the second write fails,
  the user exists with no passkey, and running the command again issues a new invite.
- **Registration without an invite is always refused, even with a session.** With
  `requireSession: false`, the plugin uses the caller's session user if there is one, and does
  not call `resolveUser`. This covers a leftover cookie, and in step 3 a headset's bearer token.
  `afterVerification` therefore refuses when there is no invite token, or when the invite's
  user is not the user the passkey is for. Adding passkeys while signed in comes with the
  `/passkeys` page (later).
- **Passkeys are discoverable, with user verification required.** Set
  `authenticatorSelection: { residentKey: 'required', userVerification: 'required' }`. Sign-in
  never asks for the address, so the passkey must be discoverable. The WebAuthn `name` is the
  email address and `displayName` is the display name. On a phone holding two accounts, the
  picker can then tell them apart even if their display names are the same.
- **`GET /api/invites/:token`** returns `{ name, email }` for an open invite, and 404 for
  anything else. The page shows whose account it is before the ceremony, and says so up front
  when a link is no longer valid.
- **The invite page has `<meta name="referrer" content="no-referrer">`**, so the token in the
  path is not sent to anyone else.

## Review Focus

- A token that is not an open invite (unknown, used, expired, replaced, or its user already has
  a passkey) must be a 4xx from `generate-register-options`, not a 500. `resolveUser` throws
  `APIError` from `better-auth/api` (Task 3 tests).
- Two tabs on one invite link must not register two passkeys. The use-up is one conditional
  `UPDATE` and must change exactly one row (Task 2 test).
- A missing `OPERATOR_TOKEN` in the Worker must refuse every operator request. It must not
  compare `undefined` with a missing header and let the request through (Task 4 test).
- `Foo@Example.com ` and `foo@example.com` must be one account (Task 4 test).
- `/invite/<token>` must serve the app, not a 404, in production. account-web's
  `cloudflare.config.ts` sets `assets.notFoundHandling: 'single-page-application'`. The dev
  server already falls back to `index.html`, so this is checked on the first deploy (step 5).
  Task 5 asserts the setting.

---

### Task 1: `auth` moves under `/api/*`

**Files:**

- Modify: `services/auth/src/index.ts`, `services/auth/src/index.test.ts` (`/health` →
  `/api/health`)
- Modify: `services/auth/cloudflare.config.ts`: replace `domains` with
  `triggers: [triggers.fetch({ pattern: 'moxia-auth.ut42tech.com/api/*', zone: 'ut42tech.com' })]`
  (`triggers` from `cf/config`)
- Modify: `services/api/src/health.ts` (fetch `https://auth/api/health`)
- Modify: `apps/mr-web/src/wiring-view.ts` (auth's line calls `${urls.auth}/api/health`)

**Interfaces:**

- Produces: `GET /api/health` on auth → `{ service: 'auth', ok: true }`. `/health` is 404.

- [ ] **Step 1:** In `src/index.test.ts`, change the `/health` tests to `/api/health`, and add
      `test('GET /health is gone', …)`, which expects 404. Run `pnpm --filter @moxia/auth test`.
      It should fail.
- [ ] **Step 2:** Move the route and change the config, `health.ts` and `wiring-view.ts`.
- [ ] **Step 3:** Run `pnpm check && pnpm test` from the root. It should pass, including api's
      development health test (`auth: true`).
- [ ] **Step 4:** Commit: `refactor(auth): serve every endpoint under /api (ADR 0018)`

### Task 2: The invite table and `InviteStore`

**Files:**

- Create: `services/auth/migrations/0002_invite.sql` (written by hand)
- Create: `services/auth/src/invites.ts`
- Test: `services/auth/src/invites.test.ts`

**Interfaces:**

- Table:
  ```sql
  create table "invite" ("id" text not null primary key, "userId" text not null unique references "user" ("id") on delete cascade, "tokenHash" text not null unique, "expiresAt" integer not null, "usedAt" integer, "createdAt" integer not null);
  ```
  Times are epoch milliseconds. The table is not Better Auth's, so it is not in Better Auth's
  date format.
- Produces (in `src/invites.ts`; it imports nothing from Better Auth):
  ```ts
  export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  export interface OpenInvite {
    userId: string;
    email: string;
    name: string;
  }
  export class InviteStore {
    constructor(db: D1Database, now?: () => number); // now defaults to Date.now
    /** Replaces the user's invite with a new one; returns the token, which is not stored. */
    issue(userId: string): Promise<{ token: string; expiresAt: number }>;
    /** The invite for this token if it is unused, unexpired and its user has no passkey. */
    findOpen(token: string): Promise<OpenInvite | null>;
    /** Uses up the open invite for this token if it belongs to userId; false otherwise. */
    consume(token: string, userId: string): Promise<boolean>;
  }
  ```
- `consume` is a single statement. It checks unused, unexpired, `userId` matches, and no row
  in `passkey` for the user, and returns `meta.changes === 1`. `findOpen` reads `user` and
  `passkey` with SQL. Those are Better Auth's tables, and reading them inside `auth` is allowed.

- [ ] **Step 1: Write the failing tests.** Each test inserts its own user row with SQL.
  - `issue` then `findOpen(token)` returns `{ userId, email, name }`. The stored `tokenHash` is
    not the token.
  - `findOpen` returns null for: an unknown token; a token after `consume`; a token when `now`
    is past `expiresAt` (construct the store with a `now` 7 days + 1 ms later); the first token
    after a second `issue` for the same user; a user with a row in `passkey`.
  - `consume(token, otherUserId)` is false, and the invite stays open.
  - `consume` twice: first true, then false.
  - Two `issue` calls for one user leave one row.
- [ ] **Step 2:** Run `pnpm --filter @moxia/auth test`. It should fail (no module).
- [ ] **Step 3:** Write the migration and `InviteStore`. Use `crypto.getRandomValues`,
      `crypto.subtle.digest('SHA-256')` with hex, and an upsert
      `insert … on conflict ("userId") do update`.
- [ ] **Step 4:** Run the tests. They should pass. Then run `pnpm --filter @moxia/auth db:generate`.
      It should print `migrations are up to date`: the drift check ignores the extra table and
      applies `0002` cleanly.
- [ ] **Step 5:** Commit: `feat(auth): invite table and store`

### Task 3: Passkey registration only by invite

**Files:**

- Create: `services/auth/src/invite-registration.ts`
- Modify: `services/auth/src/auth-options.ts`, `src/auth.ts`, `scripts/generate-migration.ts`
- Test: `services/auth/src/invite-registration.test.ts`, `src/auth-options.test.ts` (new
  third argument)

**Interfaces:**

- Consumes: `InviteStore`, `OpenInvite` (Task 2).
- Produces:
  ```ts
  // auth-options.ts: still package-only imports; the type comes from invite-registration.ts
  export function authOptions(
    settings: AuthSettings,
    database: BetterAuthOptions['database'],
    invites: InviteGate,
  ): BetterAuthOptions;
  // invite-registration.ts
  export interface InviteGate {
    findOpen(token: string): Promise<OpenInvite | null>;
    consume(token: string, userId: string): Promise<boolean>;
  }
  /** passkey()'s `registration` option: no session needed, an open invite required. */
  export function inviteRegistration(invites: InviteGate): PasskeyRegistration;
  /** For the migration script, which never registers: refuses every invite. */
  export const NO_INVITES: InviteGate;
  ```
  `PasskeyRegistration` is `NonNullable<NonNullable<Parameters<typeof passkey>[0]>['registration']>`.
- `inviteRegistration` returns `requireSession: false`, a `resolveUser` that returns
  `{ id: userId, name: email, displayName: name }`, and an `afterVerification` that calls
  `consume(context, user.id)`. Both throw `APIError` (`better-auth/api`) with `BAD_REQUEST` and
  the message `invite is not valid` when `context` is missing or the invite is not open or
  `consume` returns false. The test helper below and the page in Task 6 read that message.
- `authOptions` passes `registration: inviteRegistration(invites)` and the
  `authenticatorSelection` from "Choices". `createAuth(env)` passes `new InviteStore(env.DB)`,
  and the migration script passes `NO_INVITES`. `invite-registration.ts` imports only packages
  and types, so the Node script can still load it.

- [ ] **Step 1: Write the failing tests** in `invite-registration.test.ts`. They go over HTTP
      against the Worker (`exports.default.fetch`), with users and invites created in the test D1
      through `InviteStore`.
  - `GET /api/auth/passkey/generate-register-options?context=<open token>` → 200. The body has
    `user.name === email`, `user.displayName === name`,
    `authenticatorSelection.residentKey === 'required'` and `userVerification === 'required'`.
  - The same call with no `context`, an unknown token, a used token, an expired token (set
    `expiresAt` in the past with SQL), a replaced token, or a token whose user has a passkey →
    400, never 500.
  - `inviteRegistration(store).afterVerification` called directly: it throws `APIError` for
    `context: null`, and for a valid token with another user's id. With the right user it
    resolves, and the invite is then used.
- [ ] **Step 2:** Run the tests. They should fail.
- [ ] **Step 3:** Implement. Update the call sites of `authOptions`.
- [ ] **Step 4:** Run `pnpm --filter @moxia/auth test`. It should pass, including the drift
      test, and `db:generate` should still print `migrations are up to date`.
- [ ] **Step 5:** Commit: `feat(auth): register a passkey only with an open invite`

### Task 4: The operator route, the invite lookup and the `invite` command

**Files:**

- Create: `services/auth/src/invite-routes.ts` (a Hono sub-app, mounted in `src/index.ts`)
- Create: `services/auth/scripts/invite.ts`
- Modify: `services/auth/cloudflare.config.ts` (`OPERATOR_TOKEN: bindings.secret()`),
  `vitest.config.ts` (test binding `OPERATOR_TOKEN`), `package.json` (script)
- Test: `services/auth/src/invite-routes.test.ts`

**Interfaces:**

- `POST /api/operator/invites`, `Authorization: Bearer <OPERATOR_TOKEN>`, body
  `{ email: string, name: string }` (Zod: `z.email()` after trim and lowercase; the name is
  trimmed, 1–64 characters). Add `zod` 4.6.7, as in `packages/protocol`.
  - 201 `{ userId, inviteUrl, expiresAt }` (`expiresAt` as an ISO string)
  - 400 invalid body; 401 wrong or missing token; 409 `{ error: 'has_passkey' }`; 503 when
    `OPERATOR_TOKEN` is unset or shorter than 32 characters (the request is refused whatever it
    sends).
  - The token is compared with `crypto.subtle.timingSafeEqual` over the SHA-256 of both
    strings, so the lengths are equal.
  - The user is found with `(await auth.$context).internalAdapter.findUserByEmail`. If it exists
    and has no passkey, its name is updated when it differs. If it does not exist, it is created
    with `createUser({ email, name, emailVerified: false })`. Then `InviteStore.issue`.
- `GET /api/invites/:token` → 200 `{ name, email }` from `findOpen`, else 404
  `{ error: 'invite_not_found' }`. No auth: the token is the credential.
- Script `invite`:
  `NODE_EXTRA_CA_CERTS=$HOME/.vite-plugin-mkcert/rootCA.pem node --env-file-if-exists=.dev.vars scripts/invite.ts`.
  The CA file lets Node trust the mkcert dev server, and nothing changes for production.
  Arguments (`node:util` `parseArgs`): `--email`, `--name`, and `--url`, which defaults to
  `https://localhost:8788`. The token comes from `OPERATOR_TOKEN` in the environment. It prints
  the link and the expiry. On 401, 409 or 503 it prints a one-line reason and exits 1.

- [ ] **Step 1: Write the failing tests.**
  - With the right token, a new address → 201. `inviteUrl` matches
    `^https://moxia-auth\.ut42tech\.com/invite/[A-Za-z0-9_-]{43}$`. The user row has the
    lowercased email and `emailVerified` 0, and `GET /api/invites/<token>` gives `{ name, email }`.
  - `' Foo@Example.COM '`, then `'foo@example.com'` → one user row. The first link is now 404 on
    the lookup.
  - An address whose user has a passkey row → 409.
  - No header, a wrong token, a token of another length → 401.
  - `OPERATOR_TOKEN` unset: call the sub-app with `app.request(…, {}, { ...env, OPERATOR_TOKEN: undefined })`
    → 503, with and without an `Authorization` header.
  - Bad bodies (no `@`, empty name, 65-character name) → 400.
- [ ] **Step 2:** Run the tests. They should fail.
- [ ] **Step 3:** Implement the routes, the config and the script.
- [ ] **Step 4:** Run `pnpm --filter @moxia/auth test`. It should pass.
- [ ] **Step 5:** Commit: `feat(auth): operator invites and the invite command`

### Task 5: `apps/account-web` scaffold

**Files:**

- Create: `apps/account-web/` with `package.json` (`@moxia/account-web`; scripts `dev`, `build`,
  `test` = `vp test run`, `deploy` = `cf deploy ./dist`), `cloudflare.config.ts`,
  `vite.config.ts`, `tsconfig.json`, `index.html`, `components.json`, `src/main.tsx`,
  `src/styles.css`, `src/lib/utils.ts`, `src/routes/__root.tsx`, `src/routes/index.tsx`,
  `src/routeTree.gen.ts` (generated and committed), `src/config.test.ts`
- Modify: root `vite.config.ts` (add `'react'` to `lint.plugins`; add `**/routeTree.gen.ts`
  to fmt and lint `ignorePatterns`), `pnpm-lock.yaml`

**Interfaces:**

- `cloudflare.config.ts`: `name: 'moxia-account-web'`, the same `compatibilityDate` as mr-web,
  `assets: { notFoundHandling: 'single-page-application' }`, and
  `triggers: [triggers.fetch({ pattern: 'moxia-auth.ut42tech.com/*', zone: 'ut42tech.com' })]`.
  No Worker code.
- `vite.config.ts`: plugins `tanstackRouter({ target: 'react', autoCodeSplitting: true })`,
  `react()`, `tailwindcss()`, `mkcert()`;
  `server: { port: 8789, strictPort: true, proxy: { '/api': { target: 'https://localhost:8788', secure: false } } }`.
  The host is `localhost` only: passkeys in development work only there (ADR 0012).
  `secure: false` is for the mkcert certificate and applies to the dev proxy only.
  `test: { environment: 'happy-dom' }`.
- `tsconfig.json`: extends the base, `lib: ["es2024", "dom", "dom.iterable"]`,
  `jsx: "react-jsx"`, `types: ["vite/client"]`.
- `index.html`: `lang="ja"`, `<meta name="referrer" content="no-referrer">`, title `moxia`.
- shadcn: `pnpm dlx shadcn@4.23.1 init` (Vite, neutral), then `add button card alert`. Only
  these three components.
- `/` shows `moxia アカウント` and one line: `招待リンクやヘッドセットの承認はここで行います。`

- [ ] **Step 1:** Create the app, install, and get `pnpm --filter @moxia/account-web build`
      passing. The likely snag is the root `vite@*` override to vite-plus-core against
      plugin-react 6, Tailwind's plugin and TanStack's plugin. Record any workaround in a
      comment, as ADR 0006 did for mr-web.
- [ ] **Step 2:** `src/config.test.ts`: import the default export of `../cloudflare.config.ts`
      and assert `assets.notFoundHandling === 'single-page-application'` and the single route
      pattern. If the config cannot be imported under happy-dom, assert the same through
      `@cloudflare/config`'s `loadAndParseConfig`, as api's `vite.config.ts` does.
- [ ] **Step 3:** Run `pnpm dev` from the root. `https://localhost:8789/` shows the page, and
      `https://localhost:8789/api/health` returns auth's `{ service: 'auth', ok: true }`
      through the proxy.
- [ ] **Step 4:** Run `pnpm check && pnpm test` from the root. Both should pass.
- [ ] **Step 5:** Commit: `feat(account-web): React app on the auth host with a dev proxy to auth`

### Task 6: The `/invite/$token` page

**Files:**

- Create: `apps/account-web/src/lib/auth-client.ts`, `src/lib/invites.ts`,
  `src/invite/invite-page.tsx`, `src/routes/invite.$token.tsx`
- Test: `apps/account-web/src/invite/invite-page.test.tsx`
- Modify: `apps/account-web/package.json` (`better-auth`, `@better-auth/passkey` 1.7.28)

**Interfaces:**

- `auth-client.ts`: `export const authClient = createAuthClient({ plugins: [passkeyClient()] })`
  (`better-auth/react`, `@better-auth/passkey/client`), same origin, default base path.
- `invites.ts`:
  ```ts
  export interface InviteApi {
    lookup(token: string): Promise<{ name: string; email: string } | null>; // null on 404; throws on network or 5xx
    register(token: string): Promise<{ ok: true } | { ok: false; message: string }>;
  }
  export const inviteApi: InviteApi; // fetch('/api/invites/…') and authClient.passkey.addPasskey({ context: token })
  ```
  `register` does not ask for a session (`createSession` stays unset), so nothing stays signed
  in on this browser.
- `InvitePage({ token, api }: { token: string; api: InviteApi })`. The route passes `inviteApi`.
  The text for each state is fixed:

  | State       | Shown                                                                                                                                         |
  | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
  | loading     | `確認しています…`                                                                                                                             |
  | not found   | title `この招待リンクは使えません`; `使用済みか、期限が切れているか、正しくないリンクです。新しいリンクを運営者に依頼してください。`          |
  | ready       | title `moxia のアカウントを作成`; `{name}（{email}）のパスキーをこの端末に作成します。パスワードは使いません。`; button `パスキーを作成`      |
  | registering | the button is disabled and reads `作成しています…`                                                                                            |
  | done        | title `パスキーを作成しました`; `このパスキーでヘッドセットのサインインを承認できます。このページは閉じてかまいません。`                      |
  | failed      | alert `パスキーを作成できませんでした`; button `もう一度試す`. It looks the invite up again and goes to ready, or to not found if it was used |
  | offline     | alert `接続できませんでした。`; button `もう一度試す`                                                                                         |

- [ ] **Step 1: Write the failing tests.** Use Testing Library and a fake `InviteApi`.
  - lookup → `{ name: 'A', email: 'a@example.com' }`: the ready text includes
    `A（a@example.com）`. Clicking `パスキーを作成` calls `register('t')` once, and then shows
    done.
  - lookup → null: the not-found title, and no button.
  - register → `{ ok: false }`, then `もう一度試す` with lookup now null: the not-found title.
  - lookup throws: the offline alert. Retrying with a working lookup gives ready.
  - While `register` is pending, the button is disabled (a second click does not call it again).
- [ ] **Step 2:** Run `pnpm --filter @moxia/account-web test`. It should fail.
- [ ] **Step 3:** Implement with the shadcn `Card`, `Button` and `Alert`.
- [ ] **Step 4:** Run the tests. They should pass. Then run `pnpm check` from the root.
- [ ] **Step 5:** Commit: `feat(account-web): register the first passkey from an invite link`

### Task 7: Docs and the manual check

**Files:**

- Modify: `AGENTS.md` (Layout: `apps/account-web/`; Commands: `pnpm dev` lists account-web
  `:8789`; `.dev.vars` also needs `OPERATOR_TOKEN`; the invite command:
  `pnpm --filter @moxia/auth invite --email … --name …`)
- Modify: `docs/adr/0018-account-web-on-auth-host.md` (tick "Through the dev proxy, Better
  Auth's cookies and passkey registration work on `localhost`" once the check below passes)

- [ ] **Step 1:** Update the docs.
- [ ] **Step 2: Manual check** (desktop Chrome on the developer's computer). Put
      `OPERATOR_TOKEN` in `services/auth/.dev.vars`, run `db:migrate:local`, then `pnpm dev`.
  1. `pnpm --filter @moxia/auth invite --email you+test@example.com --name テスト` prints a
     `https://localhost:8789/invite/…` link.
  2. Opening the link shows `テスト（you+test@example.com）`. `パスキーを作成` saves a passkey
     (Chrome profile or iCloud Keychain), and the page shows done.
  3. Reloading the link shows `この招待リンクは使えません`.
  4. Running the command again for the same address prints `has a passkey` and exits 1.
  5. `https://localhost:8789/api/auth/get-session` returns `null`: registration left no session.
- [ ] **Step 3:** Run `pnpm check && pnpm test` from the root. Both should pass.
- [ ] **Step 4:** Commit: `docs: account-web and the invite command`
