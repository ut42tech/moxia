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
- Hit testing stops at that nested drawable: events arrive at the root.
- three's `HTMLTexture` (super-three 0.185) calls the old `texElementImage2D` and moves its
  element to be a direct child of the canvas, so it is not used.

## When browsers catch up

- XR routing reads `content="drawable"`: drop `layoutsubtree` in `canvas-host.ts`.
- three's `HTMLTexture` draws nested drawables: replace `ElementTexture` with it.
- TypeScript's DOM types gain the API: drop the local interfaces (`DrawableCanvas`,
  `PaintEvent`, `ElementUpload`).
