# html-panel

HTML elements drawn into the three.js scene with HTML-in-Canvas (ADR 0027), for display only
(ADR 0030): what is operated is UIKit, which also shows the drawn texture (an `Image`), lays
it out, clips and scrolls it. A general module: it knows nothing of summaries or of any other
feature that uses it.

## Imports

`src/html-panel/` imports neither `@iwsdk/core` nor anything under `src/room`, `src/scene`
or `src/speech`. It may import `three` and `react`. Import three from `'three'`.

## Parts

- `canvas-host.ts`: `HtmlCanvasHost`, one per renderer canvas. Sets the canvas's opt-in
  attribute, adopts content roots as its direct children, and owns the canvas's only
  `onpaint` handler, which paints each registered texture whose element changed.
- `element-texture.ts`: `ElementTexture`, a three `Texture` holding one element's drawn image,
  uploaded with `texElementSubImage2D` in the paint event. It keeps the same `Texture` object
  when its size changes, so whatever shows it keeps showing it.
- `html-content.ts`: `HtmlContent`: `element` (the nested `drawable`,
  `data-html-panel-content`, the only element drawn) inside a root that is the canvas's
  direct child (no transform, `pointer-events: none`), and its `texture`. `setSize(w, h)` lays
  out the visible part at a CSS size; taller content is scrolled by code (`scrollTo`,
  `contentHeight()`), so only what shows is drawn and the texture is never clipped. Do not
  clip drawn HTML with UIKit's `overflow` (or any three clipping planes): IWSDK renders both
  eyes in one pass (multiview), three projects clipping planes with one camera, and the
  clipped edges then sit at a different place in each eye. `layoutSize()` is the CSS layout
  size, never the drawn image's pixel size (in an immersive session the canvas's pixel scale
  differs between x and y).
- `react.tsx`: `renderInto(content, node)`, a React root on `content.element`. Unmount it
  (`PanelRender.unmount`) before `HtmlContent.dispose`, which removes the elements React
  renders into.

## Browser facts (Quest Browser 157–158, ADR 0027)

- The API is the current one: the canvas has `content="drawable"`, drawn elements have
  `drawable`, the canvas fires `paint` (`changedElements`) after `requestPaint()`, and WebGL 2
  uploads with `texElementSubImage2D(target, level, x, y, element, { width, height })`.
- An immersive session must request the optional feature `html-in-canvas`, or the page stops
  painting during the session. It needs the WebXR experiments flag.
- An element's own CSS transform is part of its drawn image, so the root is never drawn; a
  nested drawable inside it is.
- three's `HTMLTexture` (super-three 0.185) calls the old `texElementImage2D` and moves its
  element to be a direct child of the canvas, so it is not used.

## When browsers catch up

- three's `HTMLTexture` draws nested drawables: replace `ElementTexture` with it.
- TypeScript's DOM types gain the API: drop the local interfaces (`DrawableCanvas`,
  `PaintEvent`, `ElementUpload`).
