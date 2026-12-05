# 0008: The hand panel appears when the palm faces the user

- Status: Superseded by spec 0010 (the hand panel is gone; its contents are in the user window)
- Related: spec 0001 (alignment status), spec 0005 (microphone and the user's own caption),
  spec 0007 (depth status), ADR 0029 (no rays)

## Goal

The user's own panel (alignment, people in the room, microphone, depth, their own caption)
is easy to read and press when they want it, and out of the way otherwise. Today it is
always on, partly inside the left wrist, and hard to read.

## Behavior

1. The panel belongs to the left hand (a tracked hand or the left controller). It is hidden
   until the user turns the left palm toward their face and looks at it. Both are needed,
   so a palm that happens to face up while the user looks elsewhere does not show it.
2. It appears beside the hand on the little-finger side, between the hands, facing the
   user. It does not sit on the palm or the wrist, where Quest's own palm menu icon and the
   hand itself would cover it.
3. It follows the hand while shown, and hides when the palm turns away or the user looks
   away. Thresholds for showing and hiding differ, so it does not flicker at the edge.
4. While shown, the right index finger or the right controller's tip presses its buttons
   (no rays in mixed reality, ADR 0029). While hidden they cannot be pressed.
5. The user's own caption (spec 0005) is part of the panel, so it shows and hides with it.
   Others still see the user's caption above their head.
6. The page's status view (desktop, emulator, end-to-end tests) is unchanged.

## Acceptance criteria

- [ ] With hand tracking, turning the left palm toward the face and looking at it shows
      the panel beside the hand; lowering or turning the hand hides it.
- [ ] The same with the left controller, turning its inner side toward the face.
- [ ] The whole panel is readable: no part is inside the hand, the wrist or the controller.
- [ ] The right index finger or the right controller's tip presses the microphone button
      while the panel is shown.
- [ ] Looking away with the palm still up hides it; it does not flicker near the edges.
- [ ] The show and hide thresholds are settings in one place in the client.

## Out of scope

- Keeping the panel fixed in the room after it appears (Meta's recommendation for larger
  menus); the panel has one button.
- A right-handed option (panel on the right hand).
- Depth occlusion of the panel (spec 0007).
