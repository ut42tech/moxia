# 0012: A separate auth service with Better Auth: passkeys and device authorization, no passwords

- Status: Accepted (the flow passed on a Quest 3 and a phone on 2026-12-02); its pages
  live in `apps/account-web` and web apps on other hosts sign in by redirect (0018); the
  hosts named below moved to `moxia.dev`, with relying party ID `auth.moxia.dev` (0023)
- Date: 2026-11-27
- Amends: 0005 (adds `services/auth`), 0010 (where user identity is stored)
- Specs: 0003 (users and sign-in)

## Context

Moxia has to know which user a client is. A user's agent belongs to the user, outlives
rooms and can be reached from any client (`docs/architecture.md`), so the same person must
be recognized again on the next visit and on another device. The services also call paid
speech and language models, so an open WebSocket endpoint would let anyone spend them.

Constraints:

- Typing on a headset is slow. Sign-in should not need a keyboard on the headset.
- Stored passwords are a liability if the database leaks. Moxia should not hold any.
- Several clients will need sign-in: `mr-web` now, the console and native apps
  (`mr-unity`, `mr-visionos`) later.
- Headsets are shared. One person (an operator running a session) may sign several
  headsets in as different accounts.

## Decision

### Library and placement

- Use **Better Auth** in its own Worker, **`services/auth`**, with its own D1 database.
  Better Auth runs on Workers and takes the D1 binding directly (checked in the docs).
- It is served from its own host, **`moxia-auth.ut42tech.com`**, next to the app at
  `moxia.ut42tech.com`. A sibling host (not `auth.moxia.…`) stays within the free
  Universal SSL certificate, which covers one level of subdomain.
- `services/auth` is the only service that handles credentials. It owns the Better Auth
  tables (user, session, passkey, device codes, verification); no other service writes
  them.

### No passwords

- Email and password sign-in is off. No social providers for now. An account's only
  credentials are its **passkeys** (`@better-auth/passkey`).
- The passkey relying party ID is the auth host, `moxia-auth.ut42tech.com`, not
  `ut42tech.com`, so other sites under the domain cannot use Moxia's passkeys.

### Creating accounts: invite only

- An operator creates an account for a person's **email address** and gets a one-time
  **invite link**. Opening it on a phone or computer registers the account's first passkey.
- The email address identifies the account and is unique (Better Auth's `user` table
  requires it). It is not a credential: it is never typed to sign in, no email is sent, and
  it stays unverified. A later social sign-in (Google) can link to the account by this
  address. It stays inside `auth`; other services know a user by id and display name.
- Invites are issued from the operator console (`apps/console`, deferred) once it exists.
  Until then, an operator command calls an invite endpoint on `auth` that only operators
  can reach.
- This uses passkey-first registration (`registration.requireSession: false`). Its
  `resolveUser` hook accepts only a valid, unused, unexpired invite. Registration without
  one is refused, so the auth host cannot be used to make accounts.
- Adding another passkey to an existing account needs a signed-in session (the plugin's
  default).

### Signing in a headset: device authorization

- Headsets sign in with the core **`deviceAuthorization`** plugin (`better-auth/plugins`,
  RFC 8628). It is not the `@better-auth/oauth-provider` variant.
  1. The headset asks `auth` for a device code and shows the user code and
     `verification_uri`. There is no QR code: only the person wearing the headset sees its
     screen, so a phone cannot scan it.
  2. On a phone or computer, the person opens the approval page on the auth host, signs in
     with a passkey, sees which device is asking, and approves.
  3. The headset's polling returns a Better Auth **session token**, used as a bearer token
     (bearer plugin). The headset stores it.
- **The approval page keeps no lasting session.** It signs in with a passkey for each
  approval and signs out afterwards. A device that holds several accounts' passkeys
  therefore shows the account picker every time, and an approval cannot silently use the
  last account.
- The headset's session is long-lived, until sign-out or expiry. Switching accounts on a
  headset means signing out and starting a new device code.

### How the other services check a user

- `api` checks the bearer token by calling `auth` over a **service binding** (Better Auth's
  `getSession`). A revoked session stops working at once, and no signing keys are
  distributed. The binding points at `auth`'s `AuthService` entrypoint, whose
  `sessionUser(token)` runs `getSession` and returns only the user's id and name, so the
  email address never leaves `auth`. No session is 401; `auth` unreachable is 503, so a
  client does not drop a good token during an outage. Stateless JWT verification (Better Auth's JWT plugin and JWKS) is the
  fallback if the round trip ever matters.
- Browsers cannot set headers on a WebSocket. To join a room, the client first asks `api`
  for a **ticket** (an HTTPS request with the bearer token). The ticket is short-lived
  (about a minute), signed by `api`, and bound to the user and the room. The client opens
  the WebSocket with `?ticket=…`. `api` checks the ticket and routes the upgrade to the Room
  DO with the user id and name attached. The long-lived session token never appears in a
  URL.
- The Room DO accepts connections only through `api`, never directly from clients.
- `mr-web` calls the auth host cross-origin. Because it uses a bearer token, not cookies,
  `auth` allows the app's origin in CORS and `trustedOrigins` without credentials.

### Where user data lives

- Identity (user id, display name, passkeys, sessions) lives in `auth`'s D1.
- What Moxia keeps about a user beyond that (profile, which agent) stays in the app's D1
  `users` table, keyed by the auth user id, with `api` as its only writer (ADR 0010).
- Room logs refer to users by id. Rooms get the display name from `api` when a user joins.

## Alternatives

- **Cloudflare Access in front of the app**: no code, but the identity is the email of
  whoever signed in to the browser. On a shared headset, that is not the person using it.
  Native clients would also need their own Access flow.
- **Better Auth inside `services/api`**: one Worker fewer, but credentials and app data
  would share a Worker and a database. Every future client would have to sign in through
  Moxia's app API rather than a dedicated auth host.
- **A hosted identity provider (Auth0, Clerk, etc.)**: no auth code to maintain, but user
  data lives with a third party, it costs money at scale, and passkey and device flows
  depend on the vendor's plans.
- **Email and password, magic links or email codes**: familiar, but they mean either
  storing password hashes or sending email. Accounts would need real, reachable email
  addresses, and typing on a headset comes back.
- **Signing in with a passkey directly in the headset browser**: one device fewer per
  sign-in, but it depends on passkey support in the headset browser and still needs a
  passkey on every headset for every account. It can be added later as a second sign-in
  path.
- **Putting the session token in the WebSocket URL or `Sec-WebSocket-Protocol`**: no ticket
  step, but a long-lived credential ends up in URLs or logs.

## Consequences

- One more Worker and one more D1 database. Data that joins users with room logs is put
  together by user id across the two databases, not by SQL joins.
- The relying party ID fixes the auth host. **Changing `moxia-auth.ut42tech.com` later makes
  every registered passkey unusable.** Treat the host as permanent.
- Passkeys need a secure context whose host matches the relying party ID. A LAN IP cannot
  be one. In local development, passkeys work only from `localhost` on the developer
  machine (with a `localhost` relying party ID), or against a deployed auth host. Headsets
  are not affected: they never touch a passkey, only the device code.
- Workers Builds Previews do not support service bindings (ADR 0011), so the `api` → `auth`
  check does not run in Previews. It needs the `preview` Wrangler environment.
- D1 cannot be reached by the Better Auth CLI. Schema changes are generated as SQL and
  applied as Wrangler D1 migrations (or through a guarded migration endpoint, as in Better
  Auth's docs).
- No email is sent and none is typed to sign in. `auth`'s D1 holds each account's email
  address, which is personal data and never leaves `auth`.

## To verify

- [x] Whether Better Auth's `user` table requires `email`: it does, and it is unique
      (`@better-auth/core` 1.7.28). Accounts carry the person's real address (above), not a
      placeholder.
- [x] The full flow on hardware: a device code on a headset, approval with a passkey on
      a phone, the headset receiving its session (2026-12-02, Quest 3, production).
- [x] The account picker appears on every approval when one phone holds passkeys for several
      accounts (2026-12-02, two accounts).
- [ ] Session lifetimes and refresh for long-lived headset sessions. A session survived
      closing the browser on 2026-12-02; the 30-day expiry and its renewal cannot be seen in
      one sitting. Check again on 2027-01-05.
