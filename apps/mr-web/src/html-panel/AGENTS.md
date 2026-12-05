# html-panel

HTML elements drawn into the three.js scene with HTML-in-Canvas (ADR 0027). A general
module: it knows nothing of summaries or of any other feature that uses it.

## Imports

`src/html-panel/` imports neither `@iwsdk/core` nor anything under `src/room`, `src/scene`
or `src/speech`. It may import `three` and `react`. Import three from `'three'`.

## Parts

- `canvas-host.ts`: `HtmlCanvasHost`, one per renderer canvas. Sets the canvas's opt-in
  attributes, adopts panel roots as its direct children, and owns the canvas's only `onpaint`
  handler, which paints each registered texture whose element changed.
- `element-texture.ts`: `ElementTexture`, a three `Texture` holding one element's drawn image,
  uploaded with `texElementSubImage2D` in the paint event.
- `html-panel.ts`: `HtmlPanel`, one panel: `root` (the canvas's direct child, absolutely
  placed at its top-left; carries the XR transform, receives input) holding `content` (the
  nested `drawable`, `data-html-panel-content`, the only element drawn), and `object`, a plane
  `widthM` wide whose height follows the drawn image (0 until the first paint).
  `syncXr(localFromWorld)` writes `matrix3d(local ← world × plane's world × px → plane)` on the
  root, or clears it with `null`. `setInteractive` sets `pointer-events` on the root (off by
  default). The panel owns its `ElementTexture` and `Retargeter`; `dispose()` frees all of it.
- `retarget.ts`: `Retargeter` re-dispatches events that arrive at the root to the deepest
  content element under the point (`deepestAt` over `layoutBoxes`, from `offset*` values, which
  ignore the root's transform). A click becomes `element.click()`. `deepestAt` looks into an
  element's children only inside that element's own box, so content that overflows its
  parent (and is not clipped) cannot be hit; keep hittable content inside its parent.
- `local-space.ts`: `LocalSpace`, the session's `local` reference space; `update(frame)` gives
  `local ← world` for `syncXr`.
- `react.tsx`: `renderInto(panel, node)`, a React root on `panel.content`. Unmount it
  (`PanelRender.unmount`) before `HtmlPanel.dispose`, which removes the elements React
  renders into.

The content's top-left corner is the root's (the root has no padding or border), so the point
an event reports at the root is also the content's.

## Browser facts (Quest Browser 157–158, ADR 0027)

- The API is the current one: the canvas has `content="drawable"`, drawn elements have
  `drawable`, the canvas fires `paint` (`changedElements`) after `requestPaint()`, and WebGL 2
  uploads with `texElementSubImage2D(target, level, x, y, element, { width, height })`.
- An immersive session must request the optional feature `html-in-canvas`, or the page stops
  painting during the session. It needs the WebXR experiments flag.
- XR input routing needs the old `layoutsubtree` attribute as well, and a CSS transform on the
  canvas's direct child (the panel root) from CSS pixels to metres in the `local` space.
- An element's own CSS transform is part of its drawn image, so the transformed root is never
  drawn; a nested drawable content element inside it is.
- Hit testing stops at that nested drawable: events arrive at the root, with the root-local
  point (CSS px) in `clientX` and `clientY`.
- three's `HTMLTexture` (super-three 0.185) calls the old `texElementImage2D` and moves its
  element to be a direct child of the canvas, so it is not used.

## When browsers catch up

- XR routing reads `content="drawable"`: drop `layoutsubtree` in `canvas-host.ts`.
- three's `HTMLTexture` draws nested drawables: replace `ElementTexture` with it.
- Browsers hit-test into nested drawables (events target the content, not the root): remove
  `retarget.ts`; `Retargeter` already leaves such events alone.
- Events report a different point than root-local `clientX`/`clientY`: change
  `rootLocalPoint` in `retarget.ts`, the one place that reads it.
- TypeScript's DOM types gain the API: drop the local interfaces (`DrawableCanvas`,
  `PaintEvent`, `ElementUpload`).
