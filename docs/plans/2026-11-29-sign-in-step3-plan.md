# Sign-in step 3: device sign-in — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking.

**Goal:** A headset that is not signed in shows a code and the address of the approval
page. Someone opens `account-web`'s `/device` on another device, types the code, signs in with a passkey, sees which account the
headset will get, and approves or denies. The headset is then signed in, stays signed in after
the browser is closed, and can sign out, which shows a new code.

**Architecture:** `auth` already runs Better Auth's device authorization plugin (step 1). This
step adds its two clients. In `mr-web`, a DOM-free `DeviceSession` runs the RFC 8628 flow over
Better Auth's client and keeps the bearer token in `localStorage`. React pages render its state, and
the IWSDK scene starts only after sign-in (ADR 0022). In `account-web`, the `/device` page runs
a fixed order: sign out, passkey sign-in, claim the code, show the account, approve or deny,
sign out. The shadcn components and theme move to a new `packages/ui`, which both apps use.

**Tech Stack:** Better Auth 1.7.28 (device authorization and passkey clients), React 19.3,
Tailwind CSS 4.3, shadcn/ui, TanStack Router 1.170 (account-web only), IWSDK 1.1, Vite+ / Vitest (Workers pool for `auth`, happy-dom with Testing Library for the
apps).

**Spec:** `docs/plans/2026-11-28-sign-in-design.md` (step 3 and "Device sign-in"), spec 0003,
ADR 0012, 0018, 0019, 0022.

## Global Constraints

- Exact dependency versions (no `^`). mr-web takes account-web's versions (and adds
  `better-auth` 1.7.28): `react` / `react-dom` 19.3.1, `@types/react` 19.3.3,
  `@types/react-dom` 19.3.0, `@vitejs/plugin-react` 6.3.0, `tailwindcss` / `@tailwindcss/vite`
  4.3.5, `happy-dom` 21.0.4, `@testing-library/react` 16.3.3, `@testing-library/user-event`
  14.6.13, `class-variance-authority` 0.7.1, `cn` 0.5.2, `radix-ui` 1.8.1, `tw-animate-css`
  1.4.0, `shadcn` 4.23.1. `better-auth` stays at 1.7.28.
- The device client id stays `mr-web` (`DEVICE_CLIENT_ID`). It is the only id `validateClient`
  accepts.
- `mr-web` calls `auth` cross-origin with `Authorization: Bearer …` and `credentials: 'omit'`.
  It never relies on cookies. In development, account-web's session cookie on `localhost` would
  otherwise reach `localhost:8788`, because cookies ignore the port.
- The session token is stored only in `localStorage` under `moxia.sessionToken`. It never goes
  in a URL, a log or an error message.
- `mr-web` keeps and shows the user's id and display name only. It does not show or store the
  email address that get-session returns (spec 0003: the address stays in `auth`).
- The approval page never uses a session it did not just create with a passkey. It signs out
  on load, after every decision and after every failure.
- UI text is Japanese in both apps (`<html lang="ja">`), as in account-web.
- The scene's UI stays IWSDK's spatial UI. React does not render into the scene (ADR 0022).
- No Cloudflare resource is created and nothing is deployed (step 5).
- Done means `pnpm check && pnpm test` pass from the repo root, and the manual check in Task 8
  passes.

## How Better Auth's device plugin behaves (read in 1.7.28's source)

These facts fix the order of the approval page and how mr-web polls.

- `POST /api/auth/device/code` `{ client_id }` returns `device_code`, `user_code` (8
  characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`), `verification_uri`,
  `verification_uri_complete` (`…/device?user_code=…`), `expires_in` (1800) and `interval` (5).
- `GET /api/auth/device?user_code=…` **claims** a pending, unclaimed code for the caller's
  session. With no session it only reports the status. `client_id` and `scope` are returned
  only to the account that claimed it.
- `POST /device/approve` and `/device/deny` `{ userCode }` need a session. An unclaimed code
  fails with `DEVICE_CODE_NOT_CLAIMED`, and a code claimed by another account fails with 403.
  So the page must claim the code first, and once account A has claimed it, account B can
  never approve it.
- `POST /device/token` `{ grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
  device_code, client_id }` answers 400 with one of these `error` values:
  `authorization_pending`, `slow_down` (polled faster than `interval`), `access_denied` (the
  row is deleted), `expired_token`, `invalid_grant` or `invalid_client`. When it is approved,
  it answers 200 with `access_token` (a session token, 30 days) and `token_type: 'Bearer'`,
  and consumes the code.
- The user code is normalized: hyphens and lower case are accepted.
- The plugin rate-limits `/device` to 5 requests per IP per code lifetime (30 minutes), when
  Better Auth's rate limiter is on. That limiter is on only when `NODE_ENV` is `production`,
  and by default it counts in memory. Both are left to step 5 (see the end of this plan).

## Choices this plan makes

These are not in the design. Each one can be changed in review.

- **No device label.** The plugin stores only `clientId` and `scope`. A label such as the
  user agent would mean extending its schema with text that anyone can forge. What actually
  identifies the device is the code: the headset and the approval page both show it large, as
  `ABCD-EFGH`, next to the app's name ("Moxia（ヘッドセット）" for `mr-web`) and the account
  that will be signed in.
- **Code lifetime and interval stay at the plugin's defaults** (30 minutes, 5 seconds).
  Shorter codes would only mean more new codes while someone walks over to a computer.
- **mr-web uses Better Auth's vanilla client** (`better-auth/client` with
  `deviceAuthorizationClient()`), so requests and responses are typed from the server's
  plugins. It is configured for bearer tokens only: `fetchOptions: { credentials: 'omit' }` on the client, and each call that needs a session passes `fetchOptions: { auth: { type: 'Bearer', token } }`. Tests
  pass a stub through `fetchOptions.customFetchImpl`. Better Auth has no polling loop, so
  the loop, the retries and the stored token stay in `DeviceSession` (Better Auth's own
  device-flow docs write the loop by hand too). account-web keeps Better Auth's React
  client, adding `deviceAuthorizationClient()`.
- **No QR code.** Only the person wearing the headset sees its screen, so no phone camera can
  scan it (spec 0003 and ADR 0012 were changed for this). The headset shows the code and
  `verification_uri` with its scheme (`https://moxia-auth.ut42tech.com/device`: a bare host is opened as http, which the dev servers do not answer), and the person
  types the code on the approval page. The code input is the page's main path: it accepts
  lower case and the hyphen, and asks for the right keyboard (`autocapitalize="characters"`,
  `autocomplete="off"`, `spellcheck={false}`). The page never takes the code from the URL (`?user_code=`): a link carrying someone else's code is how device-code phishing works, and the page warns not to approve a code received from someone else (changed after a security review).
- **No re-entry to the pages once the scene has started, in this step.** Starting the scene
  is one-way until the page is reloaded. Sign-out is on the signed-in page. The room list
  (spec 0002) decides how the scene is left.
- **The signed-in page has a "続ける" button** that starts the scene. Spec 0002's room list
  replaces it.
- **No `<StrictMode>` in mr-web.** StrictMode runs effects twice in development, and starting
  the IWSDK `World` twice is not safe. The scene component also guards its start with a ref.
- **Signing out always forgets the token locally**, even when the request to `auth` fails.
  The server session then lives on until it expires, but nothing holds its token.
- **An unknown passkey gets its own message.** A refused registration can leave a passkey on
  a phone that `auth` never stored (step 2). Signing in with it fails with
  `PASSKEY_NOT_FOUND`. The page then calls `PublicKeyCredential.signalUnknownCredential()`
  where the browser has it, so the phone can remove the passkey, and asks the person to pick
  another passkey.

## Review Focus

- A leftover session cookie on the auth host must not claim a code. Without the sign-out on
  load, `GET /device` would bind the code to that account with no passkey prompt and no choice
  of account. This would break spec behavior 3. (Task 3 test:
  `signs out before anything else`.)
- `slow_down` must lengthen the polling interval (by 5 seconds, RFC 8628 §3.5), not end the
  flow. `access_denied`, `expired_token` and `invalid_grant` must lead to a new code, not a
  stuck screen. (Task 5 tests.)
- A stored token that `auth` cannot check because the network is down must not be deleted.
  Only an answer of "no session" deletes it. Otherwise a headset that boots before the Wi-Fi
  is up would be signed out. (Task 5 test.)
- StrictMode-like double mounts must not start two IWSDK worlds. (Task 6 test:
  `starts the scene once`.)
- Tailwind's preflight resets every `<button>`. That can break the "Enter XR" button IWSDK
  injects into the page. (Task 4 and Task 8 manual check.)

---

### Task 1: The device flow end to end in `auth`

Tests only. They pin behavior that mr-web and account-web rely on and that no test covers yet:
the device token works as a bearer token, sign-out revokes it, and the order of claim and
approve. The configuration from step 1 should already pass. If a test fails, stop and report;
do not change the plugin options to make it pass.

**Files:**

- Create: `services/auth/src/device-flow.test.ts`
- Modify: `services/auth/src/index.ts` (the header comment: device sign-in pages are
  account-web's `/device`)

**Interfaces:**

- Produces: nothing new. The test file has its own helper,
  `signedInAs(email: string, name: string): Promise<{ userId: string; token: string }>`. It
  creates the user and a session through `(await createAuth(env).$context).internalAdapter`
  and returns the raw session token, which the bearer plugin accepts.

- [ ] **Step 1:** Write `device-flow.test.ts` (Workers pool; requests through
      `exports.default.fetch` on `https://moxia-auth.ut42tech.com`, `Origin` set to the auth
      host for approve and deny, and `https://moxia.ut42tech.com` for token and sign-out).
      Between two polls of one code, a helper sets `"lastPolledAt" = null` on the
      `deviceCode` row, so that the 5-second interval does not need waiting:
  - `test('an approved code signs the device in, and sign-out ends the session')`: code →
    token is `authorization_pending` → `GET /api/auth/device?user_code=` with the approver's
    bearer token returns `{ status: 'pending', client_id: 'mr-web' }` → approve
    `{ success: true }` → token returns `access_token` and `token_type: 'Bearer'` →
    get-session with that token has `user.id` equal to the approver's id → `POST
    /api/auth/sign-out` with it is 200 → get-session with it is `null`.
  - `test('the code is used up by the first token')`: a second token request after success is
    400 `invalid_grant`.
  - `test('approving an unclaimed code is refused')`: approve without the GET first is 400,
    and token is still `authorization_pending`.
  - `test('a code claimed by one account cannot be approved by another')`: A claims, B's
    approve is 403, and token is still `authorization_pending`.
  - `test('a denied code gives access_denied')`.
  - `test('an expired code gives expired_token')`: set `"expiresAt"` in the past in D1; the
    token request is 400 `expired_token`, and the GET is 400 `expired_token`.
  - `test('polling faster than the interval gives slow_down')`.
  - `test('a code is redeemed only by mr-web')`: token with `client_id: 'someone-else'` is 400
    `invalid_client`.
  - `test('approve without a session is refused')`: 401.
- [ ] **Step 2:** Run `pnpm --filter @moxia/auth test`. It should pass. If the rate limiter
      answers 429 in tests, report it: it means the limiter is on in the Workers runtime, which
      step 5 must know.
- [ ] **Step 3:** Update the comment in `index.ts`, then commit:
      `test(auth): the device flow end to end with bearer sessions`

### Task 2: `packages/ui`, shared by account-web

**Files:**

- Create: `packages/ui/package.json` (`@moxia/ui`), `packages/ui/tsconfig.json`,
  `packages/ui/components.json`
- Move: `apps/account-web/src/components/ui/{alert,button,card}.tsx` →
  `packages/ui/src/components/`
- Create: `packages/ui/src/lib/utils.ts` (re-exports `cn`), `packages/ui/src/styles.css` (the
  theme: everything in account-web's `styles.css` after `@import 'tailwindcss'`, plus
  `@source './components';`)
- Modify: `apps/account-web/src/styles.css` (`@import 'tailwindcss'; @import
  '@moxia/ui/styles.css';` and `@source` for its own `src`), every import of
  `@/components/ui/…` → `@moxia/ui/components/…`, `apps/account-web/package.json`
- Delete: `apps/account-web/components.json`, `apps/account-web/src/lib/utils.ts` if nothing
  else uses it

**Interfaces:**

- Produces: `@moxia/ui` with
  `exports: { "./components/*": "./src/components/*.tsx", "./lib/*": "./src/lib/*.ts",
  "./styles.css": "./src/styles.css" }`. `react` is a peer dependency. The package's own
  dependencies are `class-variance-authority`, `cn`, `radix-ui`, `tw-animate-css` and `shadcn`
  (for `shadcn/tailwind.css`). The `components.json` aliases point at `@moxia/ui/components`
  and `@moxia/ui/lib/utils`, so `pnpm dlx shadcn add <name>` run in `packages/ui` adds a
  component there.

- [ ] **Step 1:** Move the files and change the imports. Keep the component code as it is.
- [ ] **Step 2:** Run `pnpm install`, then `pnpm --filter @moxia/account-web test` and
      `pnpm --filter @moxia/account-web build`. Both should pass. Then check that the built
      CSS still has the components' classes: `grep -c 'bg-primary' apps/account-web/dist/assets/*.css`
      should be at least 1.
- [ ] **Step 3:** Run `pnpm check`. Commit: `refactor(ui): shared shadcn components and theme
      in packages/ui (ADR 0022)`

### Task 3: account-web's `/device` approval page

**Files:**

- Modify: `apps/account-web/src/lib/auth-client.ts` (add `deviceAuthorizationClient()` from
  `better-auth/client/plugins`)
- Create: `apps/account-web/src/lib/device-approval.ts`
- Create: `apps/account-web/src/device/device-page.tsx`
- Create: `apps/account-web/src/routes/device.tsx` (`validateSearch`: optional string
  `user_code`)
- Modify: `apps/account-web/src/main.tsx`: the router keeps search values as strings, with
  `parseSearch: parseSearchWith((v) => v)` and `stringifySearch: stringifySearchWith(String)`.
  The default parser runs `JSON.parse` on each value, so `user_code=23456789` would arrive as
  a number and `2E345678` as `Infinity`. Both are possible codes, since the alphabet has 2–9.
- Test: `apps/account-web/src/lib/device-approval.test.ts`,
  `apps/account-web/src/device/device-page.test.tsx`

**Interfaces:**

- Produces (in `device-approval.ts`):
  ```ts
  export type SignInResult =
    | { ok: true; name: string; email: string }
    | { ok: false; reason: 'cancelled' | 'unknown-passkey' | 'failed' };
  export type ClaimResult =
    | { ok: true; clientId: string }
    | { ok: false; reason: 'invalid' | 'expired' | 'taken' };
  export interface DeviceApprovalApi {
    /** Ends any session on this browser. Never throws. */
    signOut(): Promise<void>;
    signIn(): Promise<SignInResult>;
    /** GET /device while signed in: binds the code to this account. */
    claim(userCode: string): Promise<ClaimResult>;
    decide(userCode: string, approve: boolean): Promise<boolean>;
  }
  export function createDeviceApprovalApi(client?: typeof authClient): DeviceApprovalApi;
  export const deviceApprovalApi: DeviceApprovalApi;
  /** The name shown for a device client id. */
  export function clientName(clientId: string): string; // 'mr-web' → 'Moxia（ヘッドセット）', else the id
  /** 'abcdefgh' or 'ABCD-EFGH' → 'ABCD-EFGH'. */
  export function formatUserCode(code: string): string;
  ```
- `signIn` calls `client.signIn.passkey({ returnWebAuthnResponse: true })`. An error with
  code `PASSKEY_NOT_FOUND` becomes `unknown-passkey`, after
  `PublicKeyCredential.signalUnknownCredential?.({ rpId: location.hostname, credentialId })`
  with the id of the WebAuthn response. A ceremony error becomes `cancelled`, and anything
  else becomes `failed`.
- `claim` maps the `expired_token` error to `expired` and any other error to `invalid`. A
  status other than `pending`, or no `client_id` (another account claimed it), becomes `taken`.

- [ ] **Step 1:** Write `device-approval.test.ts`. It builds the client with
      `createAuthClient({ plugins: […], fetchOptions: { customFetchImpl } })`, with a stub
      that answers each endpoint as Task 1's tests saw. Tests:
      `claim maps pending with a client id to ok`,
      `claim maps a missing client id to taken`,
      `claim maps expired_token to expired and other errors to invalid`,
      `decide posts to approve or deny with the user code`,
      `signOut swallows errors`, `formatUserCode adds the hyphen and upper-cases`.
- [ ] **Step 2:** Run `pnpm --filter @moxia/account-web test`. It should fail.
- [ ] **Step 3:** Implement `device-approval.ts`. Run the test again. It should pass.
- [ ] **Step 4:** Write `device-page.test.tsx` with a fake `DeviceApprovalApi` that records
      calls in order:
  - `signs out before anything else`: on mount, `signOut` is the first call, and the sign-in
    button is disabled until it resolves.
  - `asks for the code when the link has none`: an input. Submitting `abcd-efgh` continues
    with `ABCD-EFGH`.
  - `shows the code, then signs in with a passkey, then claims`: the order of calls is
    `signOut, signIn, claim`.
  - `shows the account and the app before deciding`: the name, the email, 「Moxia（ヘッドセット）」
    and `ABCD-EFGH` are visible, with 「承認」 and 「拒否」 buttons.
  - `approving signs out afterwards`, and `denying signs out afterwards`: the last call is
    `signOut`. The page says the headset is signed in, or that it was refused.
  - `a failed decision still signs out`.
  - `a code that cannot be claimed signs out and says so`: for `invalid`, `expired` and
    `taken`. The message tells the person to show a new code on the headset.
  - `an unknown passkey asks for another one`: a retry button.
  - `a cancelled passkey prompt can be retried`.
  - `the link's code stays as written`: in a route test with the real router, `/device?user_code=2E345678`
    and `?user_code=23456789` both show the code unchanged.
  - The page also signs out on `pagehide` (best effort). It is not tested.
- [ ] **Step 5:** Run the tests. They should fail.
- [ ] **Step 6:** Implement `DevicePage({ initialCode, api }: { initialCode?: string; api:
      DeviceApprovalApi })` as a state machine like `InvitePage`. Add the route, which
      passes `deviceApprovalApi`. Add `<meta name="referrer" content="no-referrer">` to the
      document while the page is shown, as the invite page does. Run the tests. They should
      pass.
- [ ] **Step 7:** Run `pnpm check`. Commit: `feat(account-web): approve a device code with a
      passkey`

### Task 4: mr-web with React, and IWSDK in `src/scene/`

The app looks the same as before after this task: the scene and the wiring view start at
once. Sign-in comes in Task 6.

**Files:**

- Move: `apps/mr-web/src/{assets,components,panel,robot,robot-component,wiring-view}.ts` and
  `src/scene-assets/` → `src/scene/`. `src/index.ts` → `src/scene/start-scene.ts`.
- Modify: `apps/mr-web/iwsdk.config.json` (`./src/scene/assets`, `./src/scene/components`),
  `src/AGENTS.md` and `README.md` (paths), `index.html` (`<html lang="ja">`, `<div
  id="root">`, `src/main.tsx`), `vite.config.ts` (add `react()` and `tailwindcss()` after
  `iwsdkDev()`; mkcert stays last), `vitest.config.ts` (happy-dom, `react()`, include
  `src/**/*.test.{ts,tsx}`), `tsconfig.json` (JSX `react-jsx`, the DOM lib, `.tsx`),
  `package.json`
- Create: `apps/mr-web/src/main.tsx`, `src/styles.css` (`@import 'tailwindcss'; @import
  '@moxia/ui/styles.css';` plus `@source` for `src/pages`), `src/pages/scene-page.tsx`
- Test: `apps/mr-web/src/pages/scene-page.test.tsx`

**Interfaces:**

- Produces:

  ```ts
  // src/scene/start-scene.ts
  /** Creates the IWSDK World in the container and registers the systems. Call once. */
  export function startScene(container: HTMLDivElement): Promise<void>;
  // src/pages/scene-page.tsx
  export function ScenePage({
    start,
  }: {
    start: (container: HTMLDivElement) => Promise<void>;
  }): JSX.Element;
  ```

  `ScenePage` renders a full-screen container and calls `start` once (guarded by a ref). The
  wiring view is shown by `startScene`, not by the page.

- [ ] **Step 1:** Write `test('starts the scene once')`: render `ScenePage` inside
      `<StrictMode>` (which runs its effect twice) and `rerender` it. `start` is called once,
      with the container element.
- [ ] **Step 2:** Move the files, add React and Tailwind, and write `main.tsx`. It renders
      `<ScenePage start={startScene} />` without StrictMode. Run `pnpm --filter @moxia/mr-web
      test`. It should pass.
- [ ] **Step 3:** Run `pnpm --filter @moxia/mr-web dev` and open `https://localhost:8081`.
      The scene renders, the wiring view lists api, auth and room, IWSDK's XR button looks
      and works as before (check its styles survived Tailwind's preflight), and
      `pnpm --filter @moxia/mr-web reference:status` still finds the project. Stop the dev
      server (`dev:down`).
- [ ] **Step 4:** Run `pnpm check && pnpm --filter @moxia/mr-web build`. Commit:
      `refactor(mr-web): React entry, IWSDK in src/scene (ADR 0022)`

### Task 5: mr-web's `DeviceSession`

**Files:**

- Create: `apps/mr-web/src/session/auth-api.ts`, `apps/mr-web/src/session/device-session.ts`
- Test: `apps/mr-web/src/session/auth-api.test.ts`,
  `apps/mr-web/src/session/device-session.test.ts`

**Interfaces:**

- Produces:
  ```ts
  // auth-api.ts
  export interface DeviceCode {
    deviceCode: string;
    userCode: string;
    verificationUri: string;
    expiresAt: number; // epoch ms, from expires_in
    intervalMs: number;
  }
  export type TokenPoll =
    | { kind: 'token'; token: string }
    | { kind: 'pending' }
    | { kind: 'slow-down' }
    | { kind: 'denied' } // access_denied
    | { kind: 'expired' }; // expired_token or invalid_grant
  export interface SessionUser {
    id: string;
    name: string;
  }
  export interface AuthApi {
    requestCode(): Promise<DeviceCode>;
    pollToken(deviceCode: string): Promise<TokenPoll>;
    /** The session's user, or null when the token is not a session. Throws when auth cannot be reached. */
    getUser(token: string): Promise<SessionUser | null>;
    signOut(token: string): Promise<void>;
  }
  /** Better Auth's vanilla client on the auth host, bearer only. */
  export function betterAuthApi(authUrl: string, customFetchImpl?: typeof fetch): AuthApi;

  // device-session.ts
  export const TOKEN_KEY = 'moxia.sessionToken';
  export type SignInState =
    | { kind: 'checking' }
    | { kind: 'unreachable' } // a stored token could not be checked; retrying
    | {
        kind: 'signed-out';
        code: DeviceCode | null;
        notice: 'denied' | 'expired' | 'unreachable' | null;
      }
    | { kind: 'signed-in'; user: SessionUser };
  type TokenStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  export class DeviceSession {
    constructor(api: AuthApi, storage: TokenStorage);
    /** For useSyncExternalStore. */
    subscribe: (listener: () => void) => () => void;
    getState: () => SignInState;
    /** Restores the stored token, or starts the device flow. Calling it again does nothing. */
    start(): void;
    signOut(): Promise<void>;
    /** Drops the shown code and requests a new one (signed out only). */
    renewCode(): void;
    /** The bearer token for api (step 4), or null. */
    token(): string | null;
    /** Stops polling and retries. */
    dispose(): void;
  }
  ```
- `getUser` keeps only `id` and `name` from get-session's `user`. Any other error from the
  client (other 4xx, 5xx, a network error) throws an `Error` whose message has the status but
  never the token. `getUser` and `signOut` take the token as a parameter and pass it as the
  request's bearer token, so they do not depend on what is stored.
- `DeviceSession` uses `setTimeout` and `Date.now()`, so tests use Vitest's fake timers. It
  retries after 5 seconds when `auth` cannot be reached (`RETRY_MS = 5000`).

- [ ] **Step 1:** Write `auth-api.test.ts` with a stub `customFetchImpl`:
      `requestCode posts the mr-web client id and maps the response` (`expiresAt = now +
      expires_in * 1000`, `intervalMs = interval * 1000`),
      `pollToken maps each error code` (all of `authorization_pending`, `slow_down`,
      `access_denied`, `expired_token`, `invalid_grant`, and an `access_token` 200),
      `getUser sends the bearer token and keeps only id and name`,
      `getUser returns null for a null session`, `getUser throws on 503 and on a network error`,
      `every request omits credentials`, `signOut posts with the bearer token`.
- [ ] **Step 2:** Run `pnpm --filter @moxia/mr-web test`. It should fail. Implement
      `auth-api.ts`. It should pass.
- [ ] **Step 3:** Write `device-session.test.ts` with a fake `AuthApi` and an in-memory
      storage:
  - `without a stored token, shows a code and polls at its interval`.
  - `a valid stored token signs in without asking for a code`.
  - `a stored token that is no session is removed, then a code is shown`.
  - `a stored token that cannot be checked is kept, and checked again`: `getUser` rejects
    once. The state is `unreachable`, and the token is still stored. After 5 seconds it is
    `signed-in`.
  - `pending keeps polling`.
  - `slow_down adds five seconds to the interval`.
  - `denied shows a new code with the denied notice`.
  - `expired shows a new code with the expired notice`.
  - `a code past its expiry is replaced without polling it`.
  - `a poll that fails keeps the code and tries again`: notice `unreachable`.
  - `a code request that fails is retried after five seconds`.
  - `a token is stored and the user is shown`: `token()` returns it.
  - `sign-out forgets the token even when the request fails`, then a new code is shown.
  - `dispose stops polling`: no API call after `dispose()`.
  - `start twice does not start two flows`.
  - `renewCode drops the current code and shows a new one`, `renewCode does nothing while
    signed in`. A code claimed by the wrong account on the approval page can never be approved
    by another (Better Auth), and closing the page without denying leaves it for 30 minutes.
- [ ] **Step 4:** Run the tests. They should fail. Implement `device-session.ts`. They should
      pass.
- [ ] **Step 5:** Run `pnpm check`. Commit: `feat(mr-web): device sign-in session with a
      stored bearer token`

### Task 6: mr-web's sign-in pages

**Files:**

- Create: `apps/mr-web/src/pages/app.tsx`, `src/pages/sign-in-page.tsx`,
  `src/pages/signed-in-page.tsx`
- Modify: `apps/mr-web/src/main.tsx` (creates one `DeviceSession` with
  `betterAuthApi(serviceUrls(location, import.meta.env).auth)` and `localStorage`, calls
  `start()`, and renders `<App session={…} startScene={startScene} />`)
- Test: `apps/mr-web/src/pages/app.test.tsx`

**Interfaces:**

- Consumes: `DeviceSession`, `SignInState` (Task 5), `ScenePage` and `startScene` (Task 4),
  `Button` and `Card` from `@moxia/ui` (Task 2).
- Produces:

  ```ts
  export function App(props: {
    session: Pick<DeviceSession, 'subscribe' | 'getState' | 'signOut'>;
    startScene: (c: HTMLDivElement) => Promise<void>;
  }): JSX.Element;
  ```

  `App` reads the state with `useSyncExternalStore`. `checking` shows 「確認しています…」.
  `unreachable` shows that the server cannot be reached and that it is retrying.
  `signed-out` shows the sign-in page: the code as `ABCD-EFGH` in large type, the
  `verificationUri` in full, an instruction to open it on a phone or computer and
  type the code, and the notice when there is one.
  The sign-in page also has 「新しいコードを表示」, which calls `renewCode()`.
  `signed-in` shows the user's name with 「サインアウト」 and 「続ける」. 「続ける」 shows
  `ScenePage`. The formatting of the code can reuse a copy of account-web's `formatUserCode`.
  It is one line, and the apps share no non-UI package yet.

- [ ] **Step 1:** Write `app.test.tsx` with a fake session whose state the test sets:
      `signed out shows the code and the full address`,
      `shows the denied and expired notices`,
      `新しいコードを表示 renews the code`,
      `signed in shows the name and not the email`,
      `sign-out calls the session`,
      `the scene starts only after 続ける` (`startScene` is not called before the click, and
      is called once after it),
      `no scene while signed out` (spec 0003: only sign-in is offered).
- [ ] **Step 2:** Run `pnpm --filter @moxia/mr-web test`. It should fail. Implement the pages
      and `main.tsx`. The tests should pass.
- [ ] **Step 3:** Run `pnpm check`. Commit: `feat(mr-web): sign-in screen with a code before the scene`

### Task 7: Docs

**Files:**

- Modify: `AGENTS.md` (Layout: `packages/ui`; mr-web's `src/pages`, `src/scene` and
  `src/session`), `apps/mr-web/README.md`, `docs/specs/0003-users-and-sign-in.md` (no ticks:
  criteria are ticked on hardware in step 5), `docs/plans/2026-11-28-sign-in-design.md`
  (step 5 gains the two items under "Left for step 5" below; the mr-web 2D decision now
  points to ADR 0022)

- [ ] **Step 1:** Make the edits. Run `pnpm check`.
- [ ] **Step 2:** Commit: `docs: device sign-in, packages/ui and mr-web's layout`

### Task 8: Manual check (before the pull request is merged)

Run `pnpm dev` with auth's local database migrated and an account invited and registered at
`https://localhost:8789` (step 2). Use two browser windows on the Mac: mr-web at
`https://localhost:8081`, and account-web at `https://localhost:8789`.

- [ ] mr-web shows a code and `https://localhost:8789/device`, and no scene.
- [ ] Opening that address, typing the code, signing in with the passkey and approving signs the mr-web tab in
      within one polling interval. It shows the account's name, not its email address.
- [ ] After approving, account-web is signed out: `GET /api/auth/get-session` in its tab
      returns `null`.
- [ ] Reloading mr-web, and closing and reopening the browser, keeps it signed in.
- [ ] 「サインアウト」 shows a new code. The old token is refused by get-session.
- [ ] Denying shows a new code with the refused notice.
- [ ] Typing the code in lower case, or without the hyphen, works.
- [ ] With a second account registered, approving with the wrong account and then denying
      leaves mr-web signed out. A new code, approved with the right account, signs it in as
      that account.
- [ ] 「続ける」 starts the scene. The wiring view and IWSDK's XR button look as before.
- [ ] The pull request lists anything here that could not be checked.

## Left for step 5

- Rate limiting. Decide whether to turn on Better Auth's limiter in the Worker, where it
  counts (memory is per isolate), and which header gives the client IP (`cf-connecting-ip`).
  Decide what to do about the plugin's `/device` rule of 5 requests per IP per 30 minutes. An
  operator approving several headsets from one phone on the lab's network can reach it. Check
  on hardware that several headsets can be approved in a row.
- Cleanup. Remove `deviceCode` rows that expired and were never polled again, together with
  the expired `verification` rows (step 2).
