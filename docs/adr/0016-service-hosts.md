# 0016: Each service on its own host; apps are static assets

- Status: Accepted; `apps/account-web` shares the auth host (0018); auxiliary Workers
  configured through `cloudflare.config.ts` by 0021; the production hosts in the table
  moved to `app.`, `api.` and `auth.moxia.dev` (0023)
- Date: 2026-11-27
- Amends: 0004 (local development)

## Context

Moxia will have several clients: `mr-web` now, and later other web apps (`vr-web`,
`desktop-web`, the console) and native ones (Unity, visionOS). `auth` already has its own
host because the passkey relying party is fixed to it (ADR 0012). We still had to decide
how clients reach `api`. ADR 0004 said local development serves the app and proxies the
services from one origin, but it did not say what production looks like.

## Decision

- Every public service has its own host, and every app is static files only:

  | Part     | Production host           | Dev server (`pnpm dev`) |
  | -------- | ------------------------- | ----------------------- |
  | `mr-web` | `moxia.ut42tech.com`      | `https://<host>:8081`   |
  | `api`    | `moxia-api.ut42tech.com`  | `https://<host>:8787`   |
  | `auth`   | `moxia-auth.ut42tech.com` | `https://<host>:8788`   |
  | `room`   | none (bindings only)      | runs inside `api`'s     |
  | `agent`  | none (bindings only)      | runs inside `api`'s     |

- Every client calls the same `api` host. Adding an app changes nothing in `api`.
- `api` and `auth` allow the apps' origins (`ALLOWED_ORIGINS`) with CORS, without
  credentials: clients send bearer tokens, not cookies. WebSocket upgrades have no CORS, so
  `api` rejects a browser `Origin` that is not on the list. A missing `Origin` (a non-browser
  client) is allowed; the join ticket (ADR 0012) covers those.
- Local development mirrors production: the app calls the services cross-origin, so CORS
  problems show up during development. In development `mr-web` derives the service URLs
  from its own hostname, so a headset that opens the LAN address reaches the services there.
- All dev servers use one local mkcert root CA (`vite-plugin-mkcert`). A headset that
  trusts the root trusts every dev origin. IWSDK's own HTTPS (`@vitejs/plugin-basic-ssl`)
  makes a separate self-signed certificate per server, so `mr-web` adds mkcert as well.
- Each Worker keeps its own directory, `wrangler.jsonc` and build (ADR 0005, 0011). In
  development, `room` and `agent` run inside `api`'s dev server as dev-only auxiliary
  Workers, and `auth` runs on its own dev server, reached through Wrangler's dev registry.
  Across separate dev processes an Agents SDK agent cannot read its Durable Object name
  (checked 2026-11-27 with `@cloudflare/vite-plugin` 1.70.2, `agents` 0.34.1). Fetch and
  plain Durable Object RPC worked across processes. Revisit when the dev registry passes
  Durable Object names.

## Alternatives

| Alternative                                                               | Why not                                                                                                                                                          |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One host per app; a small Worker in each web app forwards `/api` to `api` | One origin and no CORS, but `api`'s address would belong to one app. Every new web app needs its own forwarder, and native clients would depend on an app's host |
| `api` serves the app's files                                              | Fewest parts, but it couples the app to the API                                                                                                                  |
| Every Worker on its own dev server, joined only through the dev registry  | The most uniform setup, but agents lose their Durable Object name across processes (see above)                                                                   |

## Consequences

- Each public service needs its own custom domain, on a sibling host under the free
  Universal SSL certificate (as in ADR 0012).
- `ALLOWED_ORIGINS` is set per environment. Locally each developer lists the origins they
  open `mr-web` from in `services/api/.dev.vars` and `services/auth/.dev.vars`.
- `room` and `agent` cannot be started alone in development. They start with `api`.
