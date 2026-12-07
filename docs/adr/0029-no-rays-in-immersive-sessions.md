# 0029: No rays in immersive sessions

- Status: Accepted
- Date: 2026-12-05
- Related: ADR 0001 (IWSDK), ADR 0030 (UIKit operates, HTML draws), spec 0008, spec 0009

## Context

IWSDK gives each hand and controller three pointers: a ray, a grab and a touch (the
fingertip, or a controller's tip). The ray shows only while it is on something interactive.
On a Quest 3 in mixed reality, pointing at the summary panel with a ray took a knack: thin
targets, a pinch that had to land exactly, and a beam from the hand into the real room.
People handle real objects by grabbing and pressing them.

IWSDK ranks the pointers touch > grab > ray: within about 15 cm (leaving at 20 cm) of an
object that can be pressed (`PokeInteractable`), the touch pointer wins over grabbing.

## Decision

- In immersive sessions the ray pointer of both hands is turned off at every session start
  (`turnOffRays` in `apps/mr-web/src/scene/pointers.ts`, IWSDK's
  `input.xr.multiPointers.*.toggleSubPointer('ray', false)`). Touch and grab stay on.
- Things are pressed (buttons, by fingertip or a controller's tip) or grabbed (a pinch with
  a hand, a squeeze with a controller).
- UI lays out around the touch-over-grab priority: pressable parts are kept together and
  away from what is grabbed, so a reach for a button never becomes a drag.
- `RayInteractable` stays on panels for the mouse outside immersive sessions (IWSDK's canvas
  pointer events hit the same entities).

## Alternatives

- Horizon OS style: rays and pinch from afar, a finger up close. Familiar to Quest users,
  but it keeps the beam in mixed reality and the knack of a precise pinch.
- Moving and resizing by touching and dragging with a fingertip. Rejected: touching would
  move things by accident.

## Consequences

- Everything a user operates must be within reach; panels appear 0.55 m ahead (spec 0009).
- A press starts within 2 cm of a button and ends only 4 cm away (`applyPressHysteresis`):
  IWSDK ends it at 2 cm too, and hand-tracking noise there made one tap click twice.
- Nothing far away can be operated. No feature needs that yet.

## Revisit when

- A feature needs pointing at something out of reach (a shared image across the room, a
  remote participant's content): stop calling `turnOffRays`, and give the parts that refuse
  touch the ray again.
