# 0003: Users and sign-in

- Status: Draft
- Related: ADR 0012 (auth service), ADR 0018 (sign-in pages), spec 0002 (rooms), `docs/architecture.md`

## Goal

Each person has their own Moxia account, so their agent knows them across rooms, sessions
and devices. Signing in a headset should not need typing on the headset, and Moxia should
never store a password.

## Behavior

1. **Getting an account.** Accounts are created by an operator; there is no public sign-up.
   The operator invites a person by email address and gives them a one-time invite link.
   Opening it on a phone or computer creates the account's passkey. An account has a
   display name and an email address, which identifies the account: one address, one
   account (an alias such as `name+lab@…` makes a separate account). There is no password,
   and Moxia sends no email; the address is not typed to sign in.
2. **Signing in a headset.** A headset that is not signed in shows only the sign-in screen:
   a short code and the address of the approval page. The person opens the address on a
   phone or computer and types the code, signs in there with a passkey, sees which device is
   asking, and approves. (No QR code: the headset's screen is seen only by the person wearing
   it, so no phone camera can scan it.) The headset then shows the account's name and continues to the
   room list (spec 0002).
3. **Choosing the account at each approval.** The approval page asks for a passkey every
   time and does not stay signed in. An operator who runs shared headsets can keep several
   accounts' passkeys on one phone and pick the right account for each headset.
4. **Staying signed in.** A headset stays signed in across visits until someone signs it out
   or the session expires. The account's name is visible before entering mixed reality.
5. **Switching accounts on a headset.** "Sign out" ends the headset's session and shows a
   new code, so the next person can sign it in as their own account.
6. **Only signed-in users use Moxia.** The room list, rooms and agents need a signed-in
   account. Without one, the app and the API offer nothing but sign-in.
7. **One place to sign in.** Invite links and approvals open Moxia's account pages on the
   auth host. Whichever app or device a person comes from, they register and use their
   passkeys on the same pages.

## Acceptance criteria

Checked on 2026-12-02 in production (`app.moxia.dev`, `auth.moxia.dev`) with a Quest 3 and
a phone holding two accounts' passkeys; a code's expiry is covered by `services/auth` tests.

- [x] A headset can be signed in without typing on the headset: a code and an address on
      the headset, approval with a passkey on another device.
- [x] No password is ever asked for or stored, and no email is sent. The email address is
      never typed to sign in.
- [x] Inviting an address that already has an account with a passkey is refused.
- [x] The email address stays in the auth service; other services and the room log know
      the user by id and display name only.
- [x] An account can be created only from a valid, unused invite link. Registering without
      one, or reusing a used invite, is refused.
- [x] When one phone holds passkeys for two accounts, each approval asks which account to
      use, and the headset is signed in as the account chosen.
- [x] An approval that is not confirmed, or a code that has expired, does not sign the
      headset in.
- [x] After signing out, a headset shows a new code and has no access to rooms.
- [x] A headset that was signed in is still signed in after the browser is closed and
      reopened.
- [ ] Without a valid session, the room list API and a room's WebSocket refuse the request.
      (The WebSocket half is done: a room is joined only with a ticket from a signed-in
      user, checked in production on 2026-12-02. The room list does not exist yet.)
- [ ] The same account on two headsets is the same user, with the same agent. (The same
      user is checked: two headsets signed in as one account showed the same user id in the
      wiring room on 2026-12-02. Agents are not built yet.)

## Out of scope

- Public sign-up, sending email, signing in with an email address (password, magic link
  or code).
- Social sign-in. Google sign-in may come later, linked to an account by its email address.
- Checking that an invited address is real (it stays unverified until social sign-in needs
  it).
- Signing in with a passkey directly in the headset browser (a possible second path later).
- Roles and per-user room permissions (any signed-in user can join any room).
- Managing accounts and invites in the console; until the console exists, the operator
  uses a command.
- Signing in to web apps on other hosts (the console first): by redirect to the account
  pages, built with the console (ADR 0018).
- Account deletion and data export for a user.
