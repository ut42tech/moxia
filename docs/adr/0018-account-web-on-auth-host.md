# 0018: Sign-in pages in `apps/account-web` on the auth host; other web apps sign in by redirect

- Status: Accepted (routing on the auth host verified on 2026-12-02; redirect
  sign-in is built with the console); the host moved to `auth.moxia.dev` (0023)
- Date: 2026-11-28
- Amends: 0005 (adds `apps/account-web`), 0012 (where its pages live), 0016 (one app shares
  a service's host)
- Specs: 0003 (users and sign-in)

## Context

ADR 0012 puts the invite and device-approval pages "on the auth host", because passkeys are
bound to the relying party ID `moxia-auth.ut42tech.com`. A browser only runs a passkey
ceremony on a page whose host is the relying party ID (or under it). It did not say where
the code of those pages lives or how they are served.

ADR 0016 says every app is static files on its own host, and every service is on its own
host. The sign-in pages cannot follow that rule: on their own host they could not use
Moxia's passkeys.

More pages will need passkeys later: managing an account's passkeys, and signing in to web
apps on other hosts. The operator console (`apps/console`, on its own host) is the first
of those. It cannot run a passkey ceremony on its own host either.

## Decision

### `apps/account-web`

- A static Vite app, **`apps/account-web`**, holds every page that uses a passkey. The name
  follows ADR 0005 (experience `account`, runtime `web`).
- Pages:

  | Path        | Page                                                         | Built with  |
  | ----------- | ------------------------------------------------------------ | ----------- |
  | `/invite/…` | Open an invite link, register the account's first passkey    | spec 0003   |
  | `/device`   | Approve a headset's code (Better Auth's `verificationUri`)   | spec 0003   |
  | `/sign-in`  | Sign in with a passkey for a web app on another host (below) | the console |
  | `/passkeys` | See, add and remove the account's passkeys                   | later       |

- It holds no credentials and no Better Auth server code. It calls Better Auth's client API
  on the same origin.

### Two Workers on the auth host, split by path

- Neither Worker owns the host. Its DNS record is set in Cloudflare DNS on its own, as a
  proxied placeholder (`AAAA 100::`), and both Workers attach to it with **routes**, not a
  Custom Domain:

  | Route                           | Worker                                            |
  | ------------------------------- | ------------------------------------------------- |
  | `moxia-auth.ut42tech.com/api/*` | `services/auth`                                   |
  | `moxia-auth.ut42tech.com/*`     | `account-web` (static assets only, like `mr-web`) |

- When more than one route matches, the more specific one wins (Cloudflare's Workers
  routes documentation). Requests under `/api/` reach `auth`; everything else is served by
  `account-web`.
- `services/auth` moves from its Custom Domain to its route when `account-web` is built.
  Better Auth keeps its default base path `/api/auth`; every other endpoint of `auth` is
  also under `/api/`.
- The pages and Better Auth share one origin. The approval page uses Better Auth's cookie
  session for one approval and signs out afterwards (ADR 0012). `account-web` needs no CORS
  entry in `auth`.
- In development `account-web` runs on `https://<host>:8789` and its Vite dev server
  proxies `/api` to `auth` on `:8788`, so it is same-origin as in production.

### Web apps on other hosts sign in by redirect

- `auth` becomes an **OAuth 2.1 authorization server** with Better Auth's `oauthProvider`
  plugin (with its `jwt` plugin). A web app on another host is a public client and uses the
  authorization code flow with PKCE. Its `loginPage` is `account-web`'s `/sign-in`, which
  signs in with a passkey and returns to the app.
- Moxia's own apps are first-party clients and should not show a consent screen.
- `api` accepts these access tokens alongside device-flow session tokens. It checks them
  with `auth`'s keys or `auth` itself over the service binding. Which of the two is decided
  when the console is built.
- The console is the first such app. Later web apps on their own hosts (`desktop-web`,
  `vr-web`) use the same flow. Headsets keep the device flow (ADR 0012).
- The operator role the console needs is decided in the console's spec, not here.

### When

- `account-web` with `/invite/…` and `/device` is built with spec 0003, because headsets
  cannot be signed in without them.
- The `oauthProvider` plugin and `/sign-in` are added when the console is built. Until then,
  operators use a command (ADR 0012).

## Alternatives

| Alternative                                                                                                           | Why not                                                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth` renders the pages itself (Hono JSX)                                                                            | Fewest parts, but UI code and its deploys live inside the only service that handles credentials, and every new page grows that Worker                           |
| `account-web` as `auth`'s own static assets (one Worker)                                                              | One deploy, but with the Cloudflare Vite plugin a Worker's assets are its own Vite client build, so the app's code would move into `services/auth`'s build      |
| `account-web` on its own host, sharing the passkeys through Related Origin Requests (`/.well-known/webauthn`)         | Keeps one host per app, but browser support is uneven, Better Auth's support is unknown, and it adds another moving part tied to the permanent relying party ID |
| `account-web` on the host's Custom Domain, `auth` on the route `/api/*` (routes take precedence over a Custom Domain) | Works, but the Custom Domain creates the host's DNS record, so `auth` would depend on `account-web`: removing the app would cut off the service                 |
| The console signs in with the device flow                                                                             | No new plugin, but an operator at a computer would scan a code with a phone to open a web page                                                                  |
| Each web app registers its own passkeys (relying party ID = its host)                                                 | Each app would need its own passkeys for the same account, and only `auth` may handle credentials (ADR 0012)                                                    |

## Consequences

- An exception to ADR 0016: `account-web` shares `auth`'s host. It is the only app that
  does, because its pages are the ones that use passkeys.
- The host's DNS record and both routes are set up by hand once, outside the Workers. A
  route does not create a DNS record or a certificate; the host is a sibling of the zone, so
  the free Universal SSL certificate covers it (as in ADR 0012).
- `auth`'s route must stay more specific than `account-web`'s. Either Worker can be
  redeployed or replaced without touching the other.
- One more Worker for Workers Builds to deploy (ADR 0011).
- Every web client signs in through the same pages, so the sign-in experience and its
  security headers live in one place.
- `api` will accept two kinds of tokens once the console exists: device-flow session tokens
  from headsets and OAuth access tokens from web apps.

## To verify

- [x] On the first deploy, `/api/*` on the auth host reaches `auth` and every other path
      reaches `account-web`, with both on routes over the placeholder DNS record (2026-12-02,
      on `auth.moxia.dev`).
- [x] Through the dev proxy, Better Auth's cookies and passkey registration work on
      `localhost`.
- [x] When the console is built: `oauthProvider` with a passkey-only `/sign-in`, no consent
      screen for first-party clients (2026-12-08, ADR 0031). Checking access tokens in `api`
      is not needed yet: only `auth`'s operator API takes them.
