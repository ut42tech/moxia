# 0030: UIKit for what is operated; HTML-in-Canvas only draws

- Status: Accepted
- Date: 2026-12-05
- Related: ADR 0027 (HTML panels, amended), ADR 0029 (no rays), ADR 0032 (typeface), spec 0009

## Context

ADR 0027 drew the summary panel's HTML with HTML-in-Canvas and took its input through Quest
Browser's experimental XR input routing: the canvas's old `layoutsubtree` attribute, a CSS
transform on the panel root into the session's `local` space, and our re-dispatch of events
to the element under the point. On the headset the panel's close button did not work. The
routing is also ray-based, and rays are off (ADR 0029); touch would need our own event
synthesis.

The panel also looked narrower than it should in an immersive session: three resizes the
canvas's pixels (not its CSS size) to the XR framebuffer, so the drawn image's pixel scale
differs between x and y, and the plane's aspect was taken from that image.

UIKit already does layout, input (touch, grab, ray, mouse), clipping and scrolling. Its
`Image` takes a three `Texture`. Its bundled font has no Japanese glyphs, and it has no Markdown or images.

## Decision

- What is operated (buttons, handles, scrolling) is UIKit (IWSDK's UIKitML, `horizon` kit).
- What is only shown (text now; Markdown and images later) is HTML drawn with HTML-in-Canvas,
  and takes no input. `apps/mr-web/src/html-panel/` draws only: `HtmlContent` lays an element
  out at a CSS width and its natural height (capped at 4096 px) and holds its texture.
- A window is one UIKit panel whose body is an `Image` of that texture inside a scroll
  container. Resizing changes the HTML's width only; vertical overflow scrolls in UIKit.
- Sizes come from CSS layout, never from the drawn image's pixel size.
- From ADR 0027 this removes: `layoutsubtree`, the root's XR transform and `local` space
  (`local-space.ts`), the event re-dispatch (`retarget.ts`), and per-frame placement. Drawing
  (`content="drawable"`, the nested drawable, `ElementTexture`, the `html-in-canvas` session
  feature) stays.

## Alternatives

- HTML input by our own synthesis of DOM events from touch points: hand-written, and against
  the rule's point.
- Everything UIKit: no Markdown or images, and text from people and agents is open-ended
  while a UIKit font atlas has to be built from known characters.
- UIKit controls around a separate HTML plane scrolled with `scrollTop`: two layouts to keep
  in step, and every scroll step repaints the HTML.

## Consequences

- One rule for every panel; no experimental input path.
- A text taller than 4096 CSS px is cut off.
- UIKit's scroll container drag-scrolls on any non-mouse pointer and would take a grab, so
  windows set it to take no pointers and scroll it from buttons.

## Amendment (2026-12-08, ADR 0032)

UIKit now draws in LINE Seed JP, with an atlas the build generates from the characters its
strings use, so UIKit can show any character those strings contain, Japanese included. Labels
stay English for now; Japanese and English come later. The rule above is unchanged: what is
operated is UIKit, and what people or agents write is HTML, because its text is not known at
build time.

## Revisit when

- Content needs input inside the HTML (a link, a form): decide between UIKit for that part
  and event synthesis.
