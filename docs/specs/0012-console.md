# 0012: The operator console

- Status: Implemented
- Related: spec 0003 (users and sign-in), ADR 0018 (sign-in pages), ADR 0031 (console sign-in and operators)

## Goal

Operators, the people who give others accounts and run sessions, do it in a browser instead of
a terminal: they sign in with a passkey, see every account, and invite a group by name and
email address, with the invite link arriving by email. More operators can be appointed, so a
teacher or an assistant can help.

## Behavior

1. **Signing in.** Opening the console (`console.moxia.dev`) sends the person to Moxia's
   sign-in page on the auth host, which asks for a passkey and returns them to the console,
   signed in. There is no consent screen, and the console never asks for a password or a
   secret. A person who comes back after the sign-in has expired (one hour) touches their
   passkey again; every console sign-in asks for a passkey.
2. **Operators only.** Someone who signs in but is not an operator sees a page saying so,
   with a way to sign out. The console's API refuses them too.
3. **The account list.** An operator sees every account: display name, email address, whether
   it has a passkey ("registered"), an open invite and until when ("invited"), or neither,
   and whether it is an operator.
4. **Inviting.** An operator enters a display name and an email address. Moxia emails the
   person a single-use invite link (the box is checked by default). The console also shows the
   link to copy, whether or not the email was sent. Inviting the same address again replaces
   the old link; an address that already has a passkey is refused (spec 0003).
5. **Appointing and dismissing operators.** On a registered account an operator can make
   another account an operator or remove the role, each behind a confirmation card. The last
   operator cannot be dismissed. An account without a passkey cannot be appointed.
6. **Signing out.** The console forgets its token. The token stays valid until it expires (at
   most one hour), but permissions are read again on every request, so a dismissal or a ban
   applies at once. It keeps no refresh token and stores nothing beyond the tab's session.
7. **The first operator.** On a new deployment, a command appoints the first operator (an
   account that already has a passkey). Commands can also create invites.

## Acceptance criteria

Covered by the end-to-end tests in `e2e/tests/console.spec.ts`; the rest by `services/auth`,
`apps/account-web` and `apps/console` tests.

- [x] Locally, an account appointed by command opens the console, is sent to the sign-in
      page, signs in with a passkey, and lands on the account list with no consent page.
- [x] An operator invites a new address with the email switched off and sees a link on the
      account page's origin (`/invite/…`); the account then shows as invited.
- [x] An operator appoints another registered account after a confirmation card, and
      dismisses them after another; the badge and buttons follow.
- [x] A non-operator signs in to the console and sees the "not an operator" page; the
      browser holds no session on the auth host afterwards.
- [x] After a console sign-in, the device approval page still asks for a passkey and holds
      no session.
- [x] In production, a test account (an ordinary user) signs in to the console through the
      real redirect and reaches the "not an operator" page. Operator flows are covered
      locally, so production's test accounts never see participants' names and addresses.
- [x] The last operator cannot be dismissed, even by two requests at once.
- [x] Every admin endpoint of the auth library answers 404 over HTTP.
- [x] A request with no token, an expired token, or a token for another audience is refused
      (401); a signed-in non-operator is refused (403).
- [ ] An invite email arrives at a real address (checked once by hand after the first
      production deploy). Waiting for the Workers Paid plan: on the Free plan only verified
      addresses receive it (ADR 0031); the link is copied by hand until then.

## Out of scope

- Rooms, logs, model switching and other console features (later, on this foundation).
- Renaming or removing accounts; account deletion and data export (spec 0003).
- Roles other than operator.
- Impersonating, banning or removing users: none of it is reachable.
- Signing the console in with the device flow, a password or an email link.
