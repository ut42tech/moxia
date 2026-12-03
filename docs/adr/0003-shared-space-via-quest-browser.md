# 0003: Co-locate headsets with Quest Browser's shared reference space

- Status: Proposed (verify in the client, then accept)
- Date: 2026-11-27

## Context

Spec 0001 needs headsets in the same room to share one coordinate space. Quest Browser
(since v39) has an experimental `shared` session feature and reference space, enabled with
the "WebXR experiments" flag in `chrome://flags`. It is built on Meta's Shared Spatial
Anchors: every headset in the room gets the same space and a UUID, the first headset's
origin becomes the common origin, and the space is replaced (with a new UUID) once the
correct one is established. The `cabanier/shared-spaces` sample ran stably on two Quest 3S
headsets.

The browser's own sample renders the whole scene in the `shared` reference space. The API
does not tell a page whether it is the first headset (it never gets a `reset` event) or a
later one that has not been reset yet. The sample does not handle this; it re-reads the
UUID every second.

IWSDK (`@iwsdk/core` 1.1.0) does not support the feature. `xr.features` only maps a fixed
set of keys to WebXR features, so `'shared'` cannot be requested through it. The session is
opened with both `navigator.xr.requestSession` and `navigator.xr.offerSession`.

## Decision

- Request `'shared'` as an optional feature by wrapping `requestSession` and `offerSession`
  before `World.create`, adding it to `optionalFeatures`.
- Use `shared` as the session's reference space, as the browser sample does: IWSDK opens
  the session in `local-floor`, and on the first frame the client asks for `shared` and
  sets it as three.js's reference space. If it is not granted, keep `local-floor` and
  report that the client is not co-located.
- In a co-located session, the shared space is the moxia room's coordinate space. Public
  content and participant poses are stored and synced in it (architecture rule 4).
- Alignment is decided with the moxia room, not guessed. A client-side `SharedSpace`
  object is either `pending` or `aligned` (with its UUID). The client reports its UUID to
  the room and becomes `aligned` when:
  1. its shared space fires `reset` (a headset that joined later), or
  2. another participant in the same moxia room reports the same UUID (this also aligns
     the first headset), or
  3. it is the only participant in the moxia room with a shared space.
- A later `reset` only changes coordinates; the client stays aligned and in its moxia room.
- While `pending`, public content is hidden and nothing new is placed in the shared space.
  Private content is shown, attached to the user (head or hands), so a `reset` does not
  move it relative to the user.
- The UUID is used only for coordinates. Users pick the moxia room themselves (spec 0002).
  Room state sync goes through moxia services (ADR 0004), not the sample's PeerJS and
  third-party signalling/TURN services.
- Once this works, propose a `shared` feature flag upstream to IWSDK and drop the wrapper.

## Alternatives

- Keep IWSDK's reference space as `local-floor` and move a "shared root" entity to the
  shared space's pose every frame: a `reset` only moves that root, but it adds a second
  coordinate space to every placement and departs from how the browser sample uses the
  feature. Private versus public content is a question of what is synced, not of where it
  sits in the scene graph, so the extra root is not needed for it.
- Unity with Meta's Colocation Discovery and Group Sharing: the supported native path, but
  splits the client from the TypeScript toolchain and the IWSDK agent tooling.
- Manual calibration (users touch the same reference points): no dependency on an
  experimental feature, but adds a setup step for every session.

## Consequences

- Built on 2026-12-03 without a headset (`docs/plans/2026-12-03-shared-space-design.md`).
  The client reads the UUID from the granted space's `UUId`, as Quest Browser's sample does,
  else `uuid`, and shows it on the left-hand panel; the headset check confirms the name and
  how long `reset` takes. The emulator never grants `shared`, so it runs the fallback.
- The first headset check (2026-12-03, two Quest 3) stayed "not co-located": the build asked
  IWSDK to use `shared` from the start, so the space was requested before the first frame;
  the likely cause is that this was refused and IWSDK fell back to `local-floor` (not
  confirmed: the build did not show why). Lag, scale and movement matched. The client now
  asks on the first frame, as the sample does, and the left-hand panel shows whether
  `shared` was granted and how the request went, so a further failure tells which.
- Depends on an experimental browser feature that may change with Quest Browser updates,
  which install automatically. Each headset needs the flag enabled.
- Only works between Quest headsets in one physical room. Whether it needs internet
  access, and whether the headsets may be on different networks, is not documented; test
  it.
- The alignment rules assume that the first headset keeps its UUID and that a later
  headset gets the same UUID after its `reset`. The prototype shows each headset's UUID and
  state so this can be checked on real headsets.
- Anything IWSDK places in world space before alignment (scene understanding, anchors)
  can move at the first `reset`. Content that must stay put waits for `aligned`.
- The wrapper relies on IWSDK calling the global `navigator.xr` methods; re-check it on
  IWSDK upgrades until the upstream change lands.
