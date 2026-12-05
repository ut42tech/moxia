# The summary window, hand input, and UIKit or HTML: design

- Date: 2026-12-05
- Status: Partly superseded by spec 0010 (one user window, always there: a bar under it to
  move it, no ✕, finger scrolling, lazy follow). The findings below (pointers, grab, no
  UIKit clipping) still hold.
- Related: spec 0008 (hand panel), spec 0009 (agent summary), ADR 0001 (IWSDK), ADR 0027
  (HTML panels), `docs/plans/2026-12-04-agent-summary-design.md`

## Intent

On a Quest 3 the summary works, but its window does not feel finished:

- Its close button does not work on the headset.
- It looks narrower than it should in an immersive session (distorted).
- Its move bar looks like a placeholder, and the window cannot be resized. Resizing will
  also be needed for what comes later (shared images and other content).
- Pointing with a ray takes a knack, and in mixed reality a beam from the hand into the real
  room feels out of place.

People should handle the window the way they handle a real sheet: grab it with the hand and
press its buttons with a finger. This change removes ray pointing in immersive sessions,
settles which UI is built with UIKit and which with HTML-in-Canvas, and rebuilds the summary
window around those two rules.

## Goals

- **No rays in immersive sessions.** Neither hands nor controllers show or use a ray. Things
  are pressed (touch) or grabbed (near grab: pinch with a hand, squeeze with a controller).
  Rays may come back later: turning them off is one place in the code, and the ADR records
  why and when to revisit.
- **One rule for panels: what is operated is UIKit; what is only shown is HTML-in-Canvas.**
  Buttons, handles and scrolling are UIKit (IWSDK's default `horizon` kit parts where they
  fit); rich content (plain text now, Markdown and images later) is HTML drawn with
  HTML-in-Canvas and takes no input.
- **The summary window** is one UIKit panel:
  - the body is a UIKit scroll container holding the HTML content as an image;
  - ✕ (close) at the top-right corner, ▲ and ▼ stacked just below it on the right edge;
  - the window is moved by grabbing it up close, anywhere except near those buttons; on
    release it turns about the vertical to face the user (as the bar does today);
  - the bottom-right corner is a resize handle: grab and pull;
  - buttons and the handle stay faint and brighten while a hand is near or on them.
- **Resizing is responsive layout.** Only the window's width reaches the HTML: the content's
  CSS width follows the window's width (at a fixed pixels-per-metre, so text keeps its size)
  and the text reflows. The content's height is its natural height. The window's height only
  sets how much of the content the scroll container shows; vertical overflow scrolls, as in a
  browser window. Width and height are clamped between a minimum and a maximum.
- **Scrolling**: while the summary streams, the view follows the end of the text. ▲ stops the
  following and scrolls up a few lines; ▼ scrolls down; reaching the end again resumes the
  following. When the text fits, ▲ and ▼ are dimmed and take no presses. Scrolling sets the
  UIKit container's scroll position; the HTML is not scrolled.
- **Layout follows IWSDK's pointer priority.** Within about 15 cm of a pressable part, the
  finger's press wins over grabbing. The buttons are therefore together at the top right, and
  the resize corner (bottom right) and most of the window are farther than that from them.
  The user chose this: a reach for a button never turns into a drag.
- The distortion is fixed: the panel's size comes from layout, not from the drawn image's
  pixel size.

## Non-goals

- Restyling the hand panel (spec 0008) or other UIKit panels with the `horizon` kit.
- Markdown or images in the summary (the HTML side is ready for them; choosing the renderer
  is a separate follow-up, as spec 0009 says).
- Scrolling by dragging the text with a finger (it would make the body pressable, and then
  the window could not be grabbed; see Constraints).
- Gaze input (Quest 3 has no eye tracking).
- Changing what the summary says, or the agent side of spec 0009.
- Desktop and the room's 2D page beyond keeping them working: outside an immersive session
  the mouse keeps working through IWSDK's canvas pointer events, as today.

## Anti-goals

- HTML taking input, through hand-written event synthesis or Quest Browser's experimental XR
  input routing. The display-only rule exists to avoid both.
- Controls that need precision or a knack: thin targets, buttons smaller than a fingertip
  (all at least 2 cm), parts that give no sign a hand is on them.
- Touching that moves or resizes things by accident: moving and resizing are grabs, never
  touches.
- Hand-written replacements for what IWSDK, UIKit or `@pmndrs/handle` already do (touch and
  grab pointers, scroll containers and clipping, dragging).
- A window that can be resized to be unreadable or to fill the room.

## Constraints and findings

- **Pointers.** IWSDK's `MultiPointer` per hand has `ray`, `grab` and `touch` sub-pointers,
  ranked touch > grab > ray. Touch starts hovering within 15 cm (leaves at 20 cm) of a
  `PokeInteractable` entity and then wins over grab. Grab only targets entities with a grab
  component (`OneHandGrabbable`, `TwoHandsGrabbable`). `world.input.multiPointers.left|right
  .toggleSubPointer('ray', false)` turns rays off (`@iwsdk/xr-input` 1.1.0). The mouse outside
  an immersive session hits `RayInteractable` entities (canvas pointer events), so the window
  keeps `RayInteractable` for the mouse.
- **Grab and IWSDK.** A grab component hands moving to IWSDK's `GrabSystem`, which moves that
  entity's own object and sets `pointerEventsType = { deny: 'ray' }` on it (children inherit;
  harmless with rays off, but the mouse on desktop goes through the canvas pointer, so check
  that buttons still take the mouse). A resize handle that must not itself move needs a
  proxy: read how far the grabbed handle moved, turn it into a new window size, put the
  handle back.
- **Press and grab on one UIKit tree.** Making a UIKit button an entity of its own pulls it
  out of the UIKit layout (`TransformSystem` re-parents entity objects). So the window is one
  entity with both `PokeInteractable` and `OneHandGrabbable`, and the split is per object with
  `pointerEventsType` (inherited, own value first): the body and frame refuse touch
  (`{ deny: 'touch' }`), so touch never wins there and the window can be grabbed; the ✕▲▼
  column sets `'all'` again, so it takes touch. Check that `GrabSystem`'s
  `{ deny: 'ray' }` on the root is not overwritten by UIKit (harmless with rays off). Fallback:
  separate UIKit roots as child entities, placed in code.
- **UIKit can show and scroll the HTML.** `@pmndrs/uikit` 1.0.78: `Image` takes a three
  `Texture` as `src`; a container with `overflow: 'scroll'` clips its children and has a
  `scrollPosition` signal. So the HTML texture (an `ElementTexture`) goes into an `Image`
  inside a scroll container, sized to the content's natural size. `ElementTexture` keeps the
  same `Texture` object when it reallocates, so the `Image` keeps showing it. Set
  `keepAspectRatio: false` and give the `Image` an explicit size (its aspect is read once,
  while the texture is still 0 × 0).
- **UIKit's scroll container takes the grab.** For every pointer except the mouse, its
  pointerdown starts drag-scrolling and stops propagation, so a pinch on the body would
  scroll instead of moving the window. The scroll container gets `pointerEvents: 'none'`,
  with a hittable background on the window behind it (or `overflow: 'hidden'` with the
  `Image` moved by our code). ▲▼ still set the scroll position; the mouse wheel on desktop is
  given up.
- **Texture height.** The content is drawn at its full height. A very long text would exceed
  the GPU's maximum texture size (a few thousand pixels); clamp it. Summaries are a few
  paragraphs.
- **Distortion.** On session start three's `WebXRManager` calls
  `renderer.setSize(framebufferWidth, framebufferHeight, false)` (or the projection layer's
  texture size): the canvas's pixel size changes, its CSS size does not. Canvas pixels per
  CSS pixel then differ between x and y, and the drawn element's image size
  (`getElementImageDefaultSize`) inherits that. Today `HtmlPanel.fit()` takes the plane's
  aspect from it. With the content's size taken from its CSS layout (and UIKit laying out the
  `Image`), the drawn image's pixel scale no longer decides the shape. Not yet confirmed on
  the headset.
- **Close button.** Today an HTML button relying on the experimental input routing. It moves
  to UIKit.
- **What can be removed** once HTML takes no input: `retarget.ts`, `local-space.ts`,
  `HtmlPanel.syncXr`, the `layoutsubtree` attribute, `HtmlPanel.setInteractive`, the
  `HtmlPanelSystem`'s per-frame placement, the summary window's bar and its `HandleStore`
  move, and the HTML header with its button. Drawing (`canvas-host.ts`, `element-texture.ts`,
  the nested drawable) stays. Only `scene/summary-panel.ts` uses `HtmlPanel` today.
- **`html-in-canvas` is still needed** to draw the body (spec 0009 behavior 7 stays: without
  it the Summary button is disabled and the user is told why).
- **No ready-made window chrome.** Meta's `IsdkPanelGrabHandle` and `IsdkPanelResize` are in
  the Spatial SDK (Android), not WebXR; IWSDK's examples (`poke`, `grab`) have no window that
  moves or resizes; the `horizon` kit has buttons and icons but no window chrome.
- **Japanese.** UIKit's font has no Japanese glyphs. The title is ASCII in UIKit or inside the
  HTML; button labels are icons.
- **Placement.** The window appears 0.55 m ahead and 0.15 m below the eyes (spec 0009), in
  reach. That stays.

## Approaches

Input:

1. **No rays; grab and press by hand (chosen).** One way to handle everything, closest to
   handling real objects, no beam in the room.
2. **Horizon OS style: ray and pinch, finger up close.** Considered; the user preferred to
   drop rays for now and may bring them back later.
3. **Touch and drag by fingertip for moving and resizing.** Rejected by the user: touching
   would move things by accident.

Panel structure:

1. **One UIKit panel; the HTML content is an image inside its scroll container (chosen).**
   UIKit does layout, clipping and scrolling; HTML only draws.
2. **UIKit chrome around a separate HTML plane, scrolled with `scrollTop`.** Rejected: two
   layouts to keep in step, and every scroll step repaints the HTML.
3. **Everything HTML / everything UIKit.** Rejected: HTML would need input; UIKit has no
   Japanese glyphs and no Markdown or images.

## Design

### Input in immersive sessions (ADR)

- At session start, the `ray` sub-pointer of both hands is turned off, in one function whose
  comment points at the ADR. Touch and grab stay on.
- The hand panel keeps `PokeInteractable`; `RayInteractable` stays only for the mouse outside
  immersive sessions.
- The shared test object is unchanged (`OneHandGrabbable`).

### Panel rule (ADR, amends ADR 0027)

- UIKit for anything operated, HTML-in-Canvas for what is only shown.
- `html-panel/` becomes drawing only: a drawable element and its texture, laid out at a given
  CSS width and its natural height. The plane-and-input part goes; UIKit shows the texture.

### The summary window

```
 ╭──────────────────────────────(✕)   ✕ at the top-right corner
 │ Summary                       ▲ │   ▲▼ stacked below it on the right edge
 │ text (HTML image of the         ▼ │
 │   visible part; HTML scrolls)      │
 │ ...                                │
 ╰────────────────────────────────╯
                                    ◢  just outside the bottom-right: grab and pull to resize
   the window: grab it up close to move it (except near ✕ ▲▼)
```

- **Body**: an `Image` whose `src` is the HTML content's texture and whose size is the
  content's CSS size: the body's width and height at the fixed pixels-per-metre. The HTML
  element has that fixed size and scrolls itself (`scrollTop`, set by code: display state,
  not input, so ADR 0030 holds); only its visible part is drawn.
- **No UIKit clipping** (changed after the headset check, 2026-12-05): a UIKit scroll container
  clips with three's clipping planes, which three projects with one camera while IWSDK draws
  both eyes in one pass (multiview, always on). The clipped edges then sit at a different
  place in each eye and the text looked set back behind the window. So nothing in the window
  has `overflow`.
- **Width change** → the content's CSS width changes → the browser reflows and repaints →
  the texture is reallocated at the new size → the `Image` takes the new size. A height
  change does the same with the visible height.
- **✕**: hides the window (spec 0009: closing only hides).
- **▲▼**: scroll the HTML by a few lines; follow-the-end as in Goals. Their `pointerdown`
  stops at the buttons: `GrabSystem`'s handle on the window takes any pointer but the ray,
  and a press reaching it held the window on the fingertip, so the press never ended
  (found on the headset, 2026-12-05).
- **Move**: the window entity is `OneHandGrabbable` (translate only, no rotate). When the
  grab ends (the `Grabbed` tag goes), the window turns to face the user.
- **Resize**: the handle is an arc just outside the window's bottom-right corner (concentric
  with its rounded corner; changed after the headset check, 2026-12-05, from a mark inside
  the window). It is grabbable through a proxy (see Constraints); it
  resizes about the window's top-left corner or its centre (builder's choice, whichever feels
  steadier), clamped. Its distance to ▼ stays above 20 cm at the minimum size, so the
  minimum height follows from the button layout.
- **Near**: each part brightens while a hand is near or on it.
- **Title**: "Summary" in UIKit (ASCII), or 「要約」 inside the HTML; builder's choice.

## Verification

- Unit tests: follow-the-end scroll state and ▲▼ steps; size clamping and the content's CSS width from
  metres; the content's size taken from layout with an image whose pixel scale differs per
  axis.
- End-to-end (emulator, controllers, `e2e/src/xr.ts`): after entering XR no ray is active;
  the summary window closes when a controller touches ✕; it moves when grabbed with a
  squeeze; pulling the resize corner changes its width and the HTML content's CSS width; the
  page logs no errors (as the speech test now checks). The summary is requested from the 2D
  page before entering XR. Scrolling and follow-the-end are covered by unit tests only:
  end-to-end rooms have no conversation, so the summary is one short line, and Playwright's
  Chromium does not draw HTML into the canvas. No test hooks are added for long text.
- On the headset (the user): the look of the window, readability, that it is no longer
  narrow, grabbing near and away from the buttons, resizing by hand.

## Documents to change

- New ADR: no rays in immersive sessions (why: MR, and a knack; revisit when far objects
  need pointing).
- New ADR: UIKit for operated UI, HTML-in-Canvas display only (amends ADR 0027; its input
  routing parts are superseded).
- Spec 0009: behaviors 2 and 4 and the acceptance criteria (window controls, scrolling,
  resizing; no "by ray and by pinch").
- Spec 0008: the hand panel is pressed by finger in immersive sessions.
- `docs/architecture.md` and `apps/mr-web/src/html-panel/AGENTS.md`: html-panel is drawing
  only.

## Left to the builder

- Exact sizes (buttons, the resize handle and its grab area, minimum and maximum window
  size, lines per scroll step, pixels per metre), colours and shapes, within "buttons at least
  2 cm" and the look of the `horizon` kit.
- Whether the window is a UIKitML document or UIKit built in code (the body's `Image` takes a
  texture at run time).
- Which point stays fixed while resizing; whether the window keeps its size between closes.
