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

IWSDK (`@iwsdk/core` 1.1.0) does not support it. `xr.features` only maps a fixed set of
keys to WebXR features, so `'shared'` cannot be requested through it. The session is opened
with both `navigator.xr.requestSession` and `navigator.xr.offerSession`.

## Decision

- Request `'shared'` as an optional feature by wrapping `requestSession` and `offerSession`
  before `World.create`, adding it to `optionalFeatures`.
- Keep IWSDK's reference space as `local-floor`. Request the `shared` space separately, and
  each frame set the transform of a "shared root" entity from the pose of the shared space
  in `local-floor`. Shared content lives under this root; personal content does not.
- A space replacement only updates that transform; the client stays in its moxia room.
- The UUID is used only for coordinates. Users pick the moxia room themselves (spec 0002).
  Room state sync goes through moxia services (ADR 0004), not the sample's PeerJS and
  third-party signalling/TURN services.
- Once this works, propose a `shared` feature flag upstream to IWSDK and drop the wrapper.

## Alternatives

- Make `shared` IWSDK's reference space (`xr.referenceSpace: 'shared'`): less code, but a
  space replacement moves the whole world, including locomotion and scene understanding.
- Unity with Meta's Colocation Discovery and Group Sharing: the supported native path, but
  splits the client from the TypeScript toolchain and the IWSDK agent tooling.
- Manual calibration (users touch the same reference points): no dependency on an
  experimental feature, but adds a setup step for every session.

## Consequences

- Depends on an experimental browser feature that may change with Quest Browser updates,
  which install automatically. Each headset needs the flag enabled.
- Only works between Quest headsets in one room.
- The wrapper relies on IWSDK calling the global `navigator.xr` methods; re-check it on
  IWSDK upgrades until the upstream change lands.
