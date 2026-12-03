# 0007: Real things hide virtual content behind them

- Status: Draft
- Related: spec 0001 (shared space), spec 0005 (captions)

## Goal

Virtual content in mixed reality respects the real world's depth: a real hand, person or
piece of furniture in front of a virtual object hides it, as a real object would. Today
virtual content is always drawn on top, so a user's own hand reaching toward an object
disappears behind it, which feels wrong every time.

## Behavior

1. When the headset provides depth, real things in front of public content placed in the
   room (today: the shared test object) hide it, with soft edges.
2. These are never hidden by real depth:
   - the head markers, which sit at other participants' real heads and would be hidden by
     those heads;
   - captions above other participants' heads, which must stay readable.
3. Where the headset or browser provides no depth (another headset, the desktop emulator
   without it), mixed reality starts as before, with nothing hidden. Depth is never a
   reason a session fails to start.
4. Each headset shows whether depth is on, next to its shared-space status, so a check on
   the headset can confirm it.

## Acceptance criteria

- [ ] On a Quest 3, a hand moved in front of the shared test object hides the part of the
      object behind it, and a hand behind it does not.
- [ ] Head markers and other participants' captions stay visible when a real person or
      hand is in front of them.
- [ ] Depth and the shared space work together: two headsets align (spec 0001) with depth
      on.
- [ ] The status shows whether depth is on; without depth (the emulator without it, or
      the depth feature refused) the session starts and the status says depth is off.
- [ ] Frame rate on a Quest 3 stays as smooth as without depth, judged by eye.

## Out of scope

- Detecting and using the room's planes and meshes (placing content on real surfaces,
  physics against the room). That comes with the first feature that places content.
- The hand panel. A finger pressing it should stay in front of it, but the panel's UI
  library builds its meshes after the panel loads, and adding depth occlusion to them
  afterwards only reached part of them. Revisit with a tracked hand model that hides
  whatever is behind it, or when the UI library supports depth occlusion.
- Occluding with a tracked hand model instead of depth.
- Shadows of virtual objects on real surfaces.
