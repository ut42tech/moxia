# 0027: Text panels are HTML drawn with HTML-in-Canvas

- Status: Accepted; amended by ADR 0030 (HTML only draws: the input-routing parts below are
  superseded)
- Date: 2026-12-05

## Context

The agent's output (spec 0009) is text of any character, including Japanese, that has to be
laid out and, later, interacted with. UIKit's MSDF font has no Japanese glyphs and a glyph
atlas cannot cover arbitrary speech. Canvas 2D sprites (the captions, spec 0005) draw any
character but layout, wrapping and interaction are hand-written.

HTML-in-Canvas lets the browser draw an HTML element into a canvas texture: the element
gets `content="drawable"` (the new API; `drawable` children, `texElementSubImage2D`). It also
means panels can use the same React components and Tailwind theme as the flat pages
(`@moxia/ui`).

A spike on a Quest 3 (2026-12-04, Quest Browser 157, then 158) found:

- During an immersive session the page stops rendering and paint events stop, unless the
  session requests the optional feature `html-in-canvas`. It was granted with the WebXR
  experiments flag on; it was never tested with the flag off. With
  `optionalFeatures: ['html-in-canvas']`, panels repaint in mixed reality.
- Meta's XR input routing (design doc `designdocs/html-in-canvas-hit-testing.md` on the
  `html-in-canvas-input` branch of cabanier/webxr; shipped experimental in Quest Browser 154)
  delivered trusted pointer and click events only after the old `layoutsubtree` attribute
  was also set on the canvas. The canvas's direct child carries a CSS transform from CSS
  pixels to metres in the session's un-offset `local` reference space.
- An element's own CSS transform is part of its drawn image, so the transformed root shrinks
  to nothing when drawn. A nested drawable content element inside the root is drawn
  instead.
- DOM hit testing stops at that nested drawable, so events arrive at the root, with the
  root-local point in `clientX` and `clientY`.
- three.js `HTMLTexture` (super-three 0.185, pinned by IWSDK) calls the old
  `texElementImage2D`. three.js PR #34732 moves it to the current API, but it still moves its
  element to be a direct child of the canvas.

## Decision

- Text panels are HTML elements drawn with HTML-in-Canvas, in `apps/mr-web/src/html-panel/`.
- Every immersive session requests `html-in-canvas` as an optional feature. If it is not
  granted, features that need panels are disabled and the user is told why (spec 0009).
- The canvas gets both `content="drawable"` and the old `layoutsubtree` attribute, so XR
  routing delivers events.
- A panel is a root element (the canvas's direct child, carrying the XR transform) holding a
  nested drawable content element. Only the content element is drawn.
- Because events stop at the nested drawable and arrive at the root, `retarget.ts`
  re-dispatches each trusted event to the deepest element under the root-local point, using
  layout boxes (unaffected by the root's transform), inside the trusted event's handler so
  user activation still applies.
- The texture is our own `ElementTexture`: a three `Texture` sized to the element's snapshot
  (`getElementImageDefaultSize`, as in PR #34732), filled with `texElementSubImage2D` in the
  canvas's `paint` handler through `renderer.properties`. One `paint` handler serves every
  `ElementTexture` (by `changedElements`).
- The panel's world pose is converted into `local` space each frame, because the XR
  transform uses `local` while the scene uses Shared Spaces (ADR 0003).

## Alternatives

- UIKit: already used, but no Japanese glyphs.
- Canvas 2D sprites: any character, but layout, wrapping and input are hand-written.
- three's `HTMLTexture`: even with PR #34732 it moves its element to a direct child of the
  canvas and registers for paint only then. The nested structure XR input needs would need a
  patch that diverges from upstream: a fork to maintain.

## Consequences

- Panels depend on a Quest Browser feature behind the WebXR experiments flag; without it,
  summaries are unavailable in mixed reality.
- Three workarounds, each with its removal condition below. `retarget.ts` and the nested
  structure are the parts most likely to be wrong when browsers change.
- Panels can later share React components and the Tailwind theme with the flat pages.

## Revisit when

- Browsers hit-test into nested drawables: remove the re-dispatch (`retarget.ts`).
- XR routing reads `content="drawable"`: drop the `layoutsubtree` attribute.
- three's `HTMLTexture` handles nested drawables: replace `ElementTexture`.
