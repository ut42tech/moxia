# 0031: Console sign-in, operators and invite email

- Status: Accepted
- Date: 2026-12-08
- Amends: 0018 (closes its "to verify" item for the console)
- Related: spec 0012 (console), spec 0003 (users and sign-in), ADR 0012 (auth), 0016 (hosts), 0023 (domain), 0011 (Workers Builds), 0025 (end-to-end tests)

## Context

ADR 0018 placed the operator console on its own host and said it signs in by redirect to the
account pages, with the operator role and the token check decided when it is built. Until
then operators used `pnpm invite` with a secret token, and copied links by hand. The console
needs sign-in with a passkey, a role, an API, and a way to send invite links by email.

## Decision

### Sign-in: OAuth 2.1 code flow with PKCE

- `auth` runs Better Auth's `jwt` and `oauthProvider` plugins. The console is a public,
  first-party client (id `console`, no secret, PKCE, `skip_consent`). `loginPage` is
  account-web's `/sign-in`.
- Access tokens are JWTs signed with EdDSA, audience the operator API resource
  (`https://console.moxia.dev/api/operator`), valid for one hour. No refresh token is
  issued: `offline_access` is not among the provider's scopes. The console keeps the token in
  `sessionStorage`; when it expires, the person signs in again. Signing out only forgets the
  token: the provider (oauth-provider 1.7.28) answers `unsupported_token_type` when asked to
  revoke a live JWT, and `operatorAuth` checks tokens locally, so the token stays valid until
  it expires (at most one hour). Permissions are read on every request, so a dismissal or a
  ban applies at once.
- The console sends `prompt=login`, so every console sign-in asks for a passkey.
- The `/sign-in` session is **not** signed out before the code exchange, because the token
  exchange looks the session up. Instead it is capped at 10 minutes (the code's lifetime),
  ended by an auth after-hook at the code exchange (by the token's `sid`), and
  `/oauth2/authorize` never refreshes it (a before-hook reads the session with
  `disableRefresh`). `/device` still asks for a passkey every time and signs out on load.
- The jwt plugin's `/token` is disabled; `/oauth2/token` is the only way to get a token.
- The console client row is created by a machine-only route and command
  (`pnpm console-client`) because the plugin has no API for a fixed `client_id`. It is cached
  per isolate, so after changing it a deploy may be needed before sign-in sees the change.
- Dynamic client registration is off.

### Operators: Better Auth's admin plugin with our own access control

- A `createAccessControl` model in one module: `account: list, invite` and
  `operator: appoint, dismiss`, granted to the `operator` role; the `user` role has none.
  Impersonation, banning and the library's user permissions are granted to no one.
- The plugin's HTTP endpoints are all closed by a Hono guard in `index.ts` (404 for everything
  under `/api/auth/admin/`), because `disabledPaths` matches exact paths only and some admin
  paths take parameters. The OAuth client and resource management privileges return false
  for everyone. A test lists the plugin's endpoints from its own API object.
- Roles change through Moxia's routes. Dismissal is one atomic conditional `UPDATE`, so two
  concurrent dismissals cannot leave zero operators (the one place role changes use SQL
  directly).

### The operator API

`console.moxia.dev/api/operator/*` is a second route of the auth Worker, so the console's
calls are same-origin. One middleware decides the caller: a valid access token (issuer
`https://auth.moxia.dev/api/auth`, audience the resource) names a user, whose permission is read live from the
database on every request, with banned users refused; otherwise the operator token names the
machine; otherwise 401. Routes: `me`, `accounts`, `invites`, and `accounts/:id/role`.

- The operator token remains a machine credential for commands (`invite`, `appoint`,
  `console-client`) and test setup. No page uses it.
- CORS for the console's origin applies only to the OAuth token, revoke and metadata
  endpoints, without credentials. `trustedOrigins` is unchanged.

### Invite email

Cloudflare Email Service through a `send_email` binding restricted to `invite@moxia.dev`
(`moxia.dev` was onboarded for sending on 2026-12-08). The link is returned to the console
either way, so a lost email is not a blocker. This is the only email Moxia sends.

On the Workers Free plan, Email Service delivers only to destination addresses verified in
the Cloudflare account; any other recipient is refused (`E_RECIPIENT_PLAN_RESTRICTED`, seen
in production on 2026-12-08), and the console says the email was not sent. Sending to any
address needs the Workers Paid plan (3,000 emails a month included). While Moxia is not
public, operators copy the link from the console and pass it on; the plan changes when the
full study begins, and the code needs no change then.

### Tests

End-to-end tests run the operator flows locally. Production's test accounts are ordinary
users: they sign in through the real redirect and reach the not-operator page, which covers
hosts, routes, CORS and cookies without exposing participants' data or adding accounts that
cannot be removed.

## Alternatives

| Alternative                                             | Why not                                                                                                               |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Operators as a plain role field with one comparison     | Smallest surface, but every new role or permission is hand-written; the admin plugin declares them                    |
| Operators listed in configuration                       | Adding a person means a deploy, and the list would name people in a public repo                                       |
| Pasting the operator token into the console (a stopgap) | A long-lived secret typed into a web page and kept in the browser; rejected so the console is built once, as designed |
| Exchanging the code on a server (confidential client)   | A second moving part and a stored secret, for no gain over a public client with PKCE                                  |
| Routing the token endpoint onto the console's host      | The issuer and endpoint URLs would disagree                                                                           |
| Signing out the `/sign-in` session before the exchange  | The token exchange needs it                                                                                           |
| `disabledPaths` for the admin endpoints                 | Exact match only; parameterised paths cannot be closed                                                                |

## Consequences

- ADR 0018's last "to verify" item is closed: `oauthProvider` with a passkey-only
  `/sign-in`, no consent for first-party clients. `api` does not take these tokens yet; only
  `auth`'s operator API does.
- Changing the console client in production may need a deploy.
- Roles beyond operator can be added to the access-control module without new endpoints.
- Deploy order: apply auth's migration, deploy auth, run `pnpm console-client` and
  `pnpm appoint` against production, then deploy the console.
