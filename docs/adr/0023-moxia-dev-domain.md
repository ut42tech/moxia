# 0023: Production hosts move to `moxia.dev`: `app.`, `api.` and `auth.`

- Status: Accepted (routes and Custom Domains verified on the first deploy, 2026-12-02)
- Date: 2026-12-02
- Amends: 0012 (auth host and relying party ID), 0016 (host table), 0018 (routes on the
  auth host), 0021 (the example trigger's zone)

## Context

ADR 0012, 0016 and 0018 put production under `ut42tech.com`, a domain that also serves
the maintainer's personal site. The hosts were siblings (`moxia.`, `moxia-api.`,
`moxia-auth.`) so that each stayed one level under the zone and inside the free Universal
SSL certificate. Passkeys are bound to the auth host, and a browser shows that host to
every person who signs in.

Moxia now has a domain of its own, **`moxia.dev`**, on its own Cloudflare account. Nothing
had been deployed under the old hosts: the first deploy (sign-in step 5) had not started,
so no passkey was registered and moving costs nothing. After the first passkey, it would
cost every account a re-registration (ADR 0012).

## Decision

- Production hosts, each one level under the `moxia.dev` zone:

  | Part                  | Production host  | Dev server (`pnpm dev`) |
  | --------------------- | ---------------- | ----------------------- |
  | `mr-web`              | `app.moxia.dev`  | `https://<host>:8081`   |
  | `api`                 | `api.moxia.dev`  | `https://<host>:8787`   |
  | `auth`, `account-web` | `auth.moxia.dev` | `https://<host>:8788`   |

- **The apex `moxia.dev` is reserved for a public site** (product description, links). It
  gets no DNS record and no Worker until that site exists.
- The passkey relying party ID is the auth host, **`auth.moxia.dev`**, not `moxia.dev`: a
  site at the apex, or any other host under the domain, cannot use Moxia's passkeys. This
  keeps ADR 0012's reasoning.
- Everything else in ADR 0016 and 0018 is unchanged: every service has its own host, apps
  are static files, and `auth.moxia.dev/api/*` goes to `services/auth` while the rest of the
  host is `account-web`, attached with routes on a proxied placeholder record
  (`AAAA auth 100::`).
- `ALLOWED_ORIGINS` and the auth base URL change to the new hosts. Cookies are not scoped
  across subdomains (no `crossSubDomainCookies`), so the session cookie stays on
  `auth.moxia.dev`.

## Alternatives

| Alternative                                           | Why not                                                                                     |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Keep `ut42tech.com`                                   | A personal domain is the wrong owner for a project's sign-in host, and its lifetime differs |
| `moxia.dev` for the app, `moxia-api.` / `moxia-auth.` | Needs the sibling naming of 0012 only because of the old zone; no reason to keep it         |
| Relying party ID `moxia.dev`                          | Lets every host under the domain, including a future public site, run Moxia's passkeys      |

## Consequences

- **`auth.moxia.dev` is permanent from the first registered passkey**, as ADR 0012 says of
  its predecessor.
- A new Custom Domain fails if a DNS record already exists for its host. Check `app`, `api`
  and `auth` in the zone before deploying.
- The Cloudflare login has several accounts, so `cf` needs `CLOUDFLARE_ACCOUNT_ID` for the
  account that owns `moxia.dev`.
- ADR 0012, 0016, 0018 and 0021 keep their old host names in their text as history; their
  Status lines point here. `docs/architecture.md` and `AGENTS.md` carry the current hosts.
