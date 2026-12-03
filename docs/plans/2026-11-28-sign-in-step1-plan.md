# Sign-in step 1: Better Auth with D1 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking.

**Goal:** `services/auth` runs Better Auth on its own D1 database, with the plugins spec 0003
needs, no password sign-in, and its schema as committed SQL migrations.

**Architecture:** A pure options module builds Better Auth's configuration from explicit
settings, so the same configuration is used by the Worker (with D1), by tests, and by a Node
script that generates SQL migrations (with `node:sqlite`). The Worker builds the settings from
per-mode vars in `cloudflare.config.ts` and mounts Better Auth's handler on `/api/auth/*`.

**Tech Stack:** Better Auth 1.7.28 (`better-auth`, `@better-auth/passkey`), Cloudflare D1, Hono,
`cf` CLI, Vite+ / Vitest with `@cloudflare/vitest-plugin`.

**Spec:** `docs/plans/2026-11-28-sign-in-design.md` (step 1), spec 0003, ADR 0012, ADR 0018.

## Global Constraints

- `better-auth` and `@better-auth/passkey` at exactly `1.7.28` (the repo pins exact versions).
- Imports are extensionless, except Node-run files (`cloudflare.config.ts`, `scripts/*.ts`),
  which import local `.ts` files with the extension. `src/auth-options.ts` imports only packages,
  so the Node script can load it.
- Production is the default mode (build, deploy, tests); only `vp dev` is `development`.
- Base path `/api/auth`. `rpName` `Moxia`. Device client id `mr-web` only.
- Production: base URL `https://moxia-auth.ut42tech.com`, `rpID` `moxia-auth.ut42tech.com`.
  Development: base URL `https://localhost:8789`, `rpID` `localhost`.
- Sessions: `expiresIn` 30 days, `updateAge` 1 day.
- `emailAndPassword` disabled, no social providers, telemetry disabled.
- No Cloudflare resource is created and nothing is deployed. `--local` only.
- No secret in the repo. `BETTER_AUTH_SECRET` comes from `.dev.vars` (git-ignored) locally and
  from the test config in tests.
- Done means `pnpm check && pnpm test` pass from the repo root.

## Review Focus

- A missing or short `BETTER_AUTH_SECRET` must fail loudly, not run with Better Auth's default
  secret → `authOptions` throws for a secret under 32 characters (Task 1 test).
- A garbage bearer token on get-session must return no session, not a 500 (Task 2 test).
- Unknown paths under `/api/auth` must be 404, not 500 (Task 2 test).
- mr-web calls the device endpoints cross-origin: a preflight from a listed origin must be
  allowed on `/api/auth/*`, and one from an unlisted origin must not (Task 2 test).
- Regenerating migrations without a schema change must produce no new file (Task 1
  verification step).

---

### Task 1: Better Auth options, generated migration, drift test

**Files:**

- Modify: `services/auth/package.json` (dependencies, scripts)
- Create: `services/auth/src/auth-options.ts`
- Create: `services/auth/scripts/generate-migration.ts`
- Create: `services/auth/migrations/0001_better_auth.sql` (generated)
- Create: `services/auth/test/apply-migrations.ts`, `services/auth/test/env.d.ts`
- Modify: `services/auth/vitest.config.ts`, `services/auth/tsconfig.json` (include `scripts`,
  `test`)
- Modify: `services/auth/cloudflare.config.ts` (only the `DB` binding in this task)
- Test: `services/auth/src/auth-options.test.ts`

**Interfaces:**

- Produces (in `src/auth-options.ts`):
  ```ts
  export const DEVICE_CLIENT_ID = 'mr-web';
  export interface AuthSettings {
    baseURL: string; // origin of the pages that call Better Auth; also the device verification host
    rpID: string;
    trustedOrigins: string[];
    secret: string;
  }
  export function authOptions(
    settings: AuthSettings,
    database: BetterAuthOptions['database'],
  ): BetterAuthOptions;
  ```
- Package scripts: `db:generate` → `node scripts/generate-migration.ts`;
  `db:migrate:local` → `cf d1 migrations apply DB --local`.

- [ ] **Step 1: Add the dependencies**

Run: `pnpm --filter @moxia/auth add better-auth@1.7.28 @better-auth/passkey@1.7.28 --save-exact`
Expected: both appear in `services/auth/package.json` `dependencies` without `^`.

- [ ] **Step 2: Write the failing tests** in `src/auth-options.test.ts`

```ts
import { env } from 'cloudflare:workers';
import { getMigrations } from 'better-auth/db/migration';
import { describe, expect, test } from 'vite-plus/test';
import { authOptions, DEVICE_CLIENT_ID, type AuthSettings } from './auth-options';

const settings: AuthSettings = {
  baseURL: 'https://moxia-auth.ut42tech.com',
  rpID: 'moxia-auth.ut42tech.com',
  trustedOrigins: ['https://moxia.ut42tech.com'],
  secret: 'x'.repeat(32),
};

describe('authOptions', () => {
  test('the committed migrations match the configuration', async () => {
    const { toBeCreated, toBeAdded, toBeAddedIndexes } = await getMigrations(
      authOptions(settings, env.DB),
      { throwOnUnsafe: false },
    );
    expect({ toBeCreated, toBeAdded, toBeAddedIndexes }).toEqual({
      toBeCreated: [],
      toBeAdded: [],
      toBeAddedIndexes: [],
    });
  });

  test('passwords are off and the base path is /api/auth', () => {
    const options = authOptions(settings, env.DB);
    expect(options.emailAndPassword?.enabled).toBe(false);
    expect(options.basePath).toBe('/api/auth');
    expect(options.telemetry?.enabled).toBe(false);
    expect(options.session).toMatchObject({ expiresIn: 2_592_000, updateAge: 86_400 });
  });

  test('a short secret is refused', () => {
    expect(() => authOptions({ ...settings, secret: 'short' }, env.DB)).toThrow(
      /BETTER_AUTH_SECRET/,
    );
  });

  test('the device client id is mr-web', () => {
    expect(DEVICE_CLIENT_ID).toBe('mr-web');
  });
});
```

- [ ] **Step 3: Wire D1 and migrations into the tests**

- `cloudflare.config.ts`: add `DB: bindings.d1({ name: 'moxia-auth' })` to `env`.
- `vitest.config.ts`: make the config async; read migrations with
  `readD1Migrations(path.join(import.meta.dirname, 'migrations'))` from
  `@cloudflare/vitest-plugin`; pass `miniflare: { bindings: { TEST_MIGRATIONS, BETTER_AUTH_SECRET:
  'test-secret-not-used-anywhere-else-000' } }` to `cloudflareTest`; add
  `test: { setupFiles: ['./test/apply-migrations.ts'] }`.
- `test/apply-migrations.ts`: `await applyD1Migrations(env.DB, env.TEST_MIGRATIONS)` (from
  `cloudflare:test`, `env` from `cloudflare:workers`).
- `test/env.d.ts`: add `TEST_MIGRATIONS: D1Migration[]` to `Cloudflare.Env`.
- Run `pnpm --filter @moxia/auth types` so `Env` has `DB`.

- [ ] **Step 4: Run the tests to verify they fail**

Run: `pnpm --filter @moxia/auth test`
Expected: FAIL — `./auth-options` does not exist (and `migrations/` is empty).

- [ ] **Step 5: Implement `authOptions` in `src/auth-options.ts`**

Returns `{ appName: 'Moxia', baseURL, basePath: '/api/auth', secret, database, trustedOrigins,
emailAndPassword: { enabled: false }, session: { expiresIn: 2_592_000, updateAge: 86_400 },
telemetry: { enabled: false }, plugins: [passkey({ rpID, rpName: 'Moxia', origin: new
URL(baseURL).origin }), deviceAuthorization({ verificationUri: new URL('/device',
baseURL).href, validateClient: (id) => id === DEVICE_CLIENT_ID }), bearer()] }`. Throws
`Error('BETTER_AUTH_SECRET must be at least 32 characters')` when the secret is shorter.
Registration keeps the passkey plugin's default (`requireSession: true`); invites change it in
step 2.

- [ ] **Step 6: Implement `scripts/generate-migration.ts`**

Builds the options with `new DatabaseSync(':memory:')` (`node:sqlite`) and placeholder settings
(the schema does not depend on them), first applying every existing `migrations/*.sql` in name
order. Calls `getMigrations(...).compileMigrations()`. If the SQL is empty, prints
`migrations are up to date` and writes nothing; otherwise writes the next number,
`NNNN_better_auth.sql` (four digits, after the highest existing). Imports
`../src/auth-options.ts` with the extension.

- [ ] **Step 7: Generate the first migration**

Run: `pnpm --filter @moxia/auth db:generate`
Expected: `services/auth/migrations/0001_better_auth.sql` with `CREATE TABLE` for `user`,
`session`, `account`, `verification`, `passkey`, `deviceCode`.

- [ ] **Step 8: Check that generating again is a no-op**

Run: `pnpm --filter @moxia/auth db:generate && git status --short services/auth/migrations`
Expected: prints `migrations are up to date`; only `0001_better_auth.sql` is listed.

- [ ] **Step 9: Run the tests to verify they pass**

Run: `pnpm test` (root: `api`'s tests build and bind `auth`, see Task 2)
Expected: PASS, including auth's existing `index.test.ts` and every `api` test.

- [ ] **Step 10: Commit**

```bash
git add services/auth pnpm-lock.yaml
git commit -m "feat(auth): Better Auth options and its D1 schema as committed migrations"
```

### Task 2: Mount Better Auth in the Worker, per-mode settings

**Files:**

- Modify: `services/auth/cloudflare.config.ts`
- Create: `services/auth/src/auth.ts`
- Modify: `services/auth/src/index.ts`
- Test: `services/auth/src/auth.test.ts`; `services/api/test/api.test.ts` must keep passing
  unchanged

**Interfaces:**

- Consumes: `authOptions`, `AuthSettings`, `DEVICE_CLIENT_ID` (Task 1).
- Produces (in `src/auth.ts`):
  ```ts
  export function authSettings(env: Env): AuthSettings; // trustedOrigins = allowedOrigins(env)
  export function createAuth(env: Env): ReturnType<typeof betterAuth>; // betterAuth(authOptions(authSettings(env), env.DB))
  ```
- Vars in `cloudflare.config.ts`: `BETTER_AUTH_URL` (`https://localhost:8789` in development,
  `https://moxia-auth.ut42tech.com` otherwise), `PASSKEY_RP_ID` (`localhost` /
  `moxia-auth.ut42tech.com`), `BETTER_AUTH_SECRET: bindings.secret()`.

- [ ] **Step 1: Write the failing tests** in `src/auth.test.ts`

```ts
import { env, exports } from 'cloudflare:workers';
import { describe, expect, test } from 'vite-plus/test';
import { authSettings } from './auth';

const host = 'https://moxia-auth.ut42tech.com';
const app = 'https://moxia.ut42tech.com';
const post = (path: string, body: unknown, origin = app) =>
  exports.default.fetch(`${host}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify(body),
  });

describe('Better Auth in the auth Worker', () => {
  test('production settings (tests run in production mode)', () => {
    expect(authSettings(env)).toMatchObject({
      baseURL: 'https://moxia-auth.ut42tech.com',
      rpID: 'moxia-auth.ut42tech.com',
      trustedOrigins: ['https://moxia.ut42tech.com'],
    });
  });

  test('email sign-up is refused and creates no user', async () => {
    const res = await post('/api/auth/sign-up/email', {
      email: 'a@example.com',
      password: 'correct horse battery staple',
      name: 'A',
    });
    expect(res.ok).toBe(false);
    const { count } = (await env.DB.prepare('SELECT count(*) AS count FROM user').first<{
      count: number;
    }>())!;
    expect(count).toBe(0);
  });

  test('email sign-in is refused', async () => {
    const res = await post('/api/auth/sign-in/email', { email: 'a@example.com', password: 'x' });
    expect(res.ok).toBe(false);
  });

  test('get-session without a token is no session', async () => {
    const res = await exports.default.fetch(`${host}/api/auth/get-session`);
    expect(res.status).toBe(200);
    expect(await res.json()).toBeNull();
  });

  test('get-session with a garbage bearer token is no session', async () => {
    const res = await exports.default.fetch(`${host}/api/auth/get-session`, {
      headers: { Authorization: 'Bearer not-a-token' },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toBeNull();
  });

  test('a device code is issued to mr-web only', async () => {
    const ok = await post('/api/auth/device/code', { client_id: 'mr-web' });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({
      device_code: expect.any(String),
      user_code: expect.any(String),
      verification_uri: 'https://moxia-auth.ut42tech.com/device',
    });
    const other = await post('/api/auth/device/code', { client_id: 'someone-else' });
    expect(other.ok).toBe(false);
  });

  test('CORS preflight on /api/auth allows listed origins only', async () => {
    const preflight = (origin: string) =>
      exports.default.fetch(`${host}/api/auth/device/code`, {
        method: 'OPTIONS',
        headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' },
      });
    expect((await preflight(app)).headers.get('access-control-allow-origin')).toBe(app);
    expect(
      (await preflight('https://evil.example')).headers.get('access-control-allow-origin'),
    ).toBeNull();
  });

  test('unknown paths under /api/auth are 404', async () => {
    const res = await exports.default.fetch(`${host}/api/auth/nope`);
    expect(res.status).toBe(404);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm --filter @moxia/auth test`
Expected: FAIL — `./auth` does not exist.

- [ ] **Step 3: Add the vars and the secret to `cloudflare.config.ts`, then `pnpm --filter
  @moxia/auth types`**

Values as in this task's Interfaces block. `ALLOWED_ORIGINS` is unchanged.

- [ ] **Step 4: Implement `authSettings` and `createAuth` in `src/auth.ts`**

`createAuth` is called per request (D1 is only reachable through `env`).

- [ ] **Step 5: Mount the handler in `src/index.ts`**

`app.on(['GET', 'POST'], '/api/auth/*', (c) => createAuth(c.env).handler(c.req.raw))`, after
the existing CORS middleware. Update the comment at the top (Better Auth is now here; invites and
device sign-in pages come in the next steps). `/health` stays at `/health`.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `pnpm test` (root)
Expected: PASS. `api`'s tests run `auth` from its build through `services/api/test/workers.ts`,
which passes only text vars and Durable Objects: `auth` gets no `DB` and no secret there. That
is fine while `api` only calls `auth`'s `/health`, which never builds Better Auth. Do not
change `workers.ts` in this step; step 4 (session checks) adds D1 and the secret to it.

- [ ] **Step 7: Commit**

```bash
git add services/auth
git commit -m "feat(auth): serve Better Auth on /api/auth with per-mode settings"
```

### Task 3: Local development, docs, full check

**Files:**

- Modify: `AGENTS.md` (Commands: the two `db:` scripts)
- Modify: `docs/plans/2026-11-28-sign-in-design.md` (only if a "Left to the builder" item was
  settled differently)

- [ ] **Step 1: Add the dev secret** (the developer runs this; the file is git-ignored and is not
      read by the agent)

```bash
! printf 'BETTER_AUTH_SECRET=%s\n' "$(openssl rand -base64 32)" >> services/auth/.dev.vars
```

- [ ] **Step 2: Apply the migration locally**

Run: `pnpm --filter @moxia/auth db:migrate:local`
Expected: `0001_better_auth.sql` applied. If `cf` rejects the binding name `DB`, use the database
name `moxia-auth` in the script instead.

- [ ] **Step 3: Start dev and check by hand**

Run: `pnpm dev`, then `curl -sk https://localhost:8788/api/auth/get-session`
Expected: `null`. If the response is a "no such table" error, `vp dev` keeps its local state in
a different directory from `cf --local`: make `db:migrate:local` pass `--persist-to` with the
directory `vp dev` uses, rerun Step 2, and record it in `AGENTS.md`.

- [ ] **Step 4: Document the commands in `AGENTS.md`**

Under Commands: `pnpm --filter @moxia/auth db:generate` (after changing Better Auth's options:
writes the next migration) and `pnpm --filter @moxia/auth db:migrate:local` (before `pnpm dev`,
after pulling a new migration). Mention that `services/auth/.dev.vars` needs
`BETTER_AUTH_SECRET`.

- [ ] **Step 5: Full check**

Run: `pnpm check && pnpm test`
Expected: both pass.

- [ ] **Step 6: Commit**

```bash
git add AGENTS.md docs/plans services/auth/package.json
git commit -m "docs: auth migration commands for local development"
```
