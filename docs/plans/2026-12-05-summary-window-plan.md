# Summary window, hand input, UIKit or HTML: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the summary window as one UIKit panel operated by hand (no rays in
immersive sessions), with the HTML content drawn as a display-only image inside a UIKit
scroll container, resizable from its bottom-right corner.

**Architecture:** `html-panel/` shrinks to drawing only (an HTML element and its texture at a
given CSS width). The summary window is a UIKitML panel (`summary.uikitml`) whose body is an
`Image` showing that texture inside an `overflow: scroll` container; ✕▲▼ take touch, the rest
of the window is grabbed (`OneHandGrabbable`) to move; a resize handle inside it drives the
window's size through `@pmndrs/handle`. Rays are turned off at session start.

**Tech Stack:** IWSDK 1.1.0 (`@iwsdk/core`, `@iwsdk/xr-input`), `@pmndrs/uikit` 1.0.78 and
the `horizon` kit through UIKitML, `@pmndrs/handle` 6.6.32, React, Vitest, Playwright.

**Spec:** `docs/plans/2026-12-05-summary-window-design.md` (read it first).

## Global Constraints

- No rays in immersive sessions; touch and grab stay on. Outside sessions the mouse works as
  today (`RayInteractable` stays on the window and the hand panel for that).
- UIKit for what is operated; HTML-in-Canvas only draws. No HTML input of any kind.
- Buttons at least 2 cm; ✕ at the top-right corner, ▲ and ▼ stacked below it on the right
  edge; resize handle at the bottom-right corner, at least 20 cm from ▼ at the minimum size.
- Resizing changes only the HTML content's CSS width (text keeps its size); its height is
  natural; the window's height only sets the scroll viewport.
- Pixels per metre: 1200 CSS px/m (today: 480 px across 0.4 m). Window size limits:
  width 0.30–0.80 m, height 0.36–0.60 m (raised from 0.30 in review: 20 cm from ▼ to the
  resize handle); first shown at 0.40 × 0.36 m.
- `[data-html-panel-content]` and `[data-summary-text]` stay on the content (e2e reads them).
- Run Vite+ through pnpm. `pnpm check && pnpm test` before each commit; `pnpm e2e` at the end.
- The repo is public: no research notes in code, commits or docs.

## Review Focus

- A summary that streams while the window is closed, then is reopened: it shows the end of
  the text (follow on). Test in Task 1.
- Resizing narrower makes the text taller: the scroll position must stay valid (clamped to
  the new maximum) and follow-the-end must stay at the end. Test in Task 1.
- A resize drag past the limits: the size stops at the limit and the handle does not drift
  away from the corner. Test in Task 2.
- A content height above the GPU texture limit: the drawn height is clamped (4096 px), not
  a failed upload. Test in Task 4.
- Entering a second session after leaving one: rays are off again. Test in Task 3.

---

### Task 1: Scroll state of the summary body

**Files:**

- Create: `apps/mr-web/src/scene/summary-scroll.ts`
- Test: `apps/mr-web/src/scene/summary-scroll.test.ts`

**Interfaces:**

- Produces: `class SummaryScroll` with
  - `constructor(stepPx = 120)`
  - `layout(contentPx: number, viewPx: number): void` — content height and viewport height
    in CSS px; clamps the position; keeps it at the end while following.
  - `up(): void`, `down(): void` — one step; `up` stops following; reaching the end with
    `down` (or a layout where the end is reached) resumes it.
  - `follow(): void` — on, and jump to the end (a new request).
  - `readonly position: number` (CSS px from the top), `readonly canUp: boolean`,
    `readonly canDown: boolean`.

- [ ] **Step 1: Write the failing tests** (`summary-scroll.test.ts`, Vitest)
  - `follows the end while streaming`: `layout(500, 300)` → `position === 200`; `layout(800, 300)` → `500`.
  - `up stops following; layout keeps the place`: after `layout(800,300)`, `up()` → `380`; `layout(1000,300)` → still `380`.
  - `down to the end resumes following`: from `380`, `down()` → `500`; `layout(1000,300)` → `700`.
  - `text that fits cannot scroll`: `layout(200,300)` → `position 0`, `canUp false`, `canDown false`.
  - `narrowing keeps the position valid`: `up()` twice from end of `layout(800,300)`, then `layout(400,300)` → `position <= 100`.
  - `follow() after reading back jumps to the end`: after `up()`, `follow()`, `layout(900,300)` → `600`.
- [ ] **Step 2:** `pnpm --filter @moxia/mr-web exec vp test summary-scroll` → FAIL (module missing).
- [ ] **Step 3:** Implement `SummaryScroll` as specified (pure, no DOM, no UIKit).
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** Commit `feat(mr-web): scroll state for the summary body`.

### Task 2: Window size

**Files:**

- Create: `apps/mr-web/src/scene/window-size.ts`
- Test: `apps/mr-web/src/scene/window-size.test.ts`

**Interfaces:**

- Produces:
  - `const PX_PER_M = 1200`
  - `const WINDOW_LIMITS = { minWidthM: 0.3, maxWidthM: 0.8, minHeightM: 0.3, maxHeightM: 0.6 }`
  - `const WINDOW_START = { widthM: 0.4, heightM: 0.36 }`
  - `class WindowSize { widthM: number; heightM: number; constructor(start = WINDOW_START);
    resizeBy(dxM: number, dyM: number): void; get cssWidth(): number }` — `resizeBy` takes the
    handle's movement in the window's plane (x right, y up; pulling down-right grows: width
    += dx, height -= dy), clamped. The window's top-left corner stays put (builder decision
    in the design: chosen because the handle then stays under the hand).
  - `cssWidth = Math.round(widthM * PX_PER_M)`.

- [ ] **Step 1: Write the failing tests**
  - `starts at 0.40 × 0.36 m, 480 px wide`.
  - `pulling right and down grows`: `resizeBy(0.1, -0.05)` → `0.5 × 0.41`, `cssWidth 600`.
  - `clamps at the limits`: `resizeBy(1, -1)` → `0.8 × 0.6`; `resizeBy(-1, 1)` → `0.3 × 0.3`.
  - `a drag back from past the limit moves at once`: from `0.8` after `resizeBy(1,0)`, `resizeBy(-0.1,0)` → `0.7` (the size is clamped, not an accumulated overshoot).
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** run → PASS.
- [ ] **Step 5:** Commit `feat(mr-web): summary window size and its limits`.

### Task 3: No rays in immersive sessions

**Files:**

- Create: `apps/mr-web/src/scene/pointers.ts`
- Test: `apps/mr-web/src/scene/pointers.test.ts`
- Modify: `apps/mr-web/src/scene/start-scene.ts` (the `sessionstart` listener)

**Interfaces:**

- Produces: `function turnOffRays(input: { multiPointers: Record<'left' | 'right',
  { toggleSubPointer(kind: 'ray', enabled: boolean): boolean } > }): void`. Its doc comment
  names the ADR added in Task 6 and says how to bring rays back.

- [ ] **Step 1: Failing test**: a fake with both hands records `toggleSubPointer('ray', false)` once per hand; calling it again (a second session) records it again.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement; call `turnOffRays(world.input)` first in the `sessionstart` listener of `start-scene.ts` (check the actual property name on `World` for the `XRInputManager`; `world.input` in IWSDK 1.1.0).
- [ ] **Step 4:** run → PASS; `pnpm check`.
- [ ] **Step 5:** Commit `feat(mr-web): no rays in immersive sessions`.

### Task 4: html-panel draws only

**Files:**

- Create: `apps/mr-web/src/html-panel/html-content.ts` (replaces `html-panel.ts`)
- Test: `apps/mr-web/src/html-panel/html-content.test.ts` (replaces `html-panel.test.ts`)
- Delete: `html-panel.ts`, `html-panel.test.ts`, `retarget.ts`, `retarget.test.ts`,
  `local-space.ts`, `local-space.test.ts`
- Modify: `html-panel/index.ts`, `html-panel/react.tsx` (takes `HtmlContent`),
  `html-panel/canvas-host.ts` (drop `layoutsubtree` and its comment),
  `html-panel/AGENTS.md`, `scene/html-panel-access.ts` (+ test), `scene/html-panels.ts`
  (no per-frame placement; it only puts `htmlPanels` on the world)

**Interfaces:**

- Consumes: `HtmlCanvasHost`, `ElementTexture` (unchanged).
- Produces:
  - `const MAX_DRAWN_PX = 4096`
  - `class HtmlContent { readonly element: HTMLElement; readonly texture: ElementTexture;
    constructor(host: HtmlCanvasHost, renderer: WebGLRenderer, options: { className?: string });
    setWidth(cssPx: number): void; layoutSize(): { width: number; height: number };
    onLayout(listener: () => void): () => void; dispose(): void }`
    - `element` is the nested drawable (`drawable`, `data-html-panel-content`) inside a root
      that is a direct child of the canvas; the root has no transform and `pointer-events: none`.
    - `layoutSize()` is the CSS layout size (`offsetWidth`, `offsetHeight`), height clamped to
      `MAX_DRAWN_PX`; never the drawn image's pixel size (the distortion fix).
    - `onLayout` fires when the texture's `resize` event fires (the drawn size changed) and
      on `setWidth`.
  - `HtmlPanels.create(options: { className?: string }): HtmlContent` (renamed return type;
    `sessionGranted` and `supportedInSession` unchanged).
  - `renderInto(content: HtmlContent, node: ReactNode): PanelRender`.

- [ ] **Step 1: Failing tests** (`html-content.test.ts`, jsdom like the old test): the element is a drawable child of a canvas child; `setWidth(600)` sets the element's CSS width to `600px`; `layoutSize()` returns the layout size even when the texture reports a different aspect (stub `getElementImageDefaultSize` to `{width: 1600, height: 300}` and layout to `600 × 400` → `{600, 400}`); a layout height of `5000` returns `4096`; `dispose()` removes the root.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement `HtmlContent`; delete the input-routing files; update the index, `react.tsx`, `canvas-host.ts`, the access helper, `HtmlPanelSystem`, and `html-panel/AGENTS.md` (drawing only; UIKit shows the texture; no input).
- [ ] **Step 4:** `pnpm --filter @moxia/mr-web exec vp test html-panel scene/html-panel` → PASS. `summary-panel.ts` does not compile yet: Task 5 rewrites it, so commit Tasks 4 and 5 together if `pnpm check` must pass per commit.
- [ ] **Step 5:** (committed with Task 5.)

### Task 5: The summary window on UIKit

**Files:**

- Create: `apps/mr-web/public/ui/summary.uikitml`
- Rewrite: `apps/mr-web/src/scene/summary-panel.ts` (`SummaryPanelSystem`)
- Modify: `apps/mr-web/src/scene/summary-view.tsx` (+ test): text only (no header, no
  button, no fixed height); `scene/summary-placement.ts` keeps `summaryPlacement` and `facing`
- Modify: `apps/mr-web/src/scene/status-view.ts`, `room/room-status.ts` (+ tests): one status
  line for e2e, see below

**Interfaces:**

- Consumes: `SummaryScroll` (Task 1), `WindowSize`, `PX_PER_M` (Task 2), `HtmlContent`,
  `renderInto`, `htmlPanelsOf` (Task 4), `summaryPlacement`, `facing`, `SummaryContent`.
- Produces (for e2e): status line `summary window: hidden` or
  `summary window: (x, y, z) w×h` — position of the window's centre in the scene, size in
  metres to 2 decimals, e.g. `summary window: (0.00, 1.45, -0.55) 0.40×0.36`. Added through
  a getter passed to `showStatus` (as `depth` is), returning `{ position: Vec3; widthM;
  heightM } | null`.

UIKitML layout (`summary.uikitml`; ids are the contract with the system):

- `window` root: background, rounded, the whole window's hit area for grabbing
  (`pointerEventsType: { deny: 'touch' }`).
- `title`: "Summary" (ASCII).
- `body`: `overflow: scroll`, `pointerEvents: 'none'` (UIKit's drag-scroll would take the
  grab); inside it `image` (`Image`, `keepAspectRatio: false`).
- `controls` column at the right edge, `pointerEventsType: 'all'`: `close` (✕, top-right
  corner), `up` (▲), `down` (▼); lucide icons; ≥ 2 cm; `:hover` brightens.
- `resize` at the bottom-right corner, `:hover` brightens, `pointerEventsType: { deny: 'touch' }`.

System behaviour (`SummaryPanelSystem`):

- `init`: the window entity gets `PanelUI` (`summary.uikitml`), `RayInteractable` (mouse),
  `PokeInteractable`, `OneHandGrabbable` (`translate: true`, `rotate: false`, no scale).
  Create the `HtmlContent` (`className` for the text's look), render `SummaryView` into it.
- After the document loads: `image.setProperties({ src: content.texture })`; wire `close`
  → hide, `up`/`down` → `SummaryScroll`; bind a `HandleStore` (translate) on the `resize`
  object with a proxy target; each frame, the proxy's offset in the window's plane goes to
  `WindowSize.resizeBy`, then the proxy is reset.
- On size change: `content.setWidth(size.cssWidth)`; set the window's and body's UIKit size
  from metres; on `content.onLayout`, set the `image` size from `content.layoutSize()` (CSS px
  → UIKit units at the window's scale) and call `scroll.layout(contentPx, viewPx)`, then set
  the body's scroll position (`scrollPosition.value = [0, position * unitsPerPx]`) and
  dim/disable `up`/`down` from `canUp`/`canDown`.
- On a new request (`outputs.busy` rising): show at `summaryPlacement`, `scroll.follow()`.
- When `Grabbed` leaves the window entity: turn it with `facing` (as the bar's release did).
- Hidden: `visible = false`, buttons refuse pointers (as today).

- [ ] **Step 1: Failing tests**: `summary-view.test.tsx` — renders only `[data-summary-text]` with the text and the status line (no button); `room-status.test.ts` — `statusLines` prints `summary window: hidden` and `summary window: (0.00, 1.45, -0.55) 0.40×0.36`.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Write `summary.uikitml`, rewrite `SummaryPanelSystem`, trim `SummaryView`, add the status line.
- [ ] **Step 4:** `pnpm check && pnpm test` → PASS. In the managed browser (`pnpm dev`, `iwsdk xr enter`, then the IWSDK CLI `ui`/`xr` commands from `iwsdk-ui` and `iwsdk-grab`): the window shows after 「要約」, ✕ closes it with a controller touch, a squeeze moves it, the corner resizes it.
- [ ] **Step 5:** Commit Tasks 4–5: `feat(mr-web): the summary window is a UIKit panel; HTML only draws`.

### Task 6: End-to-end checks and documents

**Files:**

- Modify: `e2e/src/xr.ts` (helpers), `e2e/tests/summary.spec.ts` (new test)
- Create: `docs/adr/0029-no-rays-in-immersive-sessions.md`,
  `docs/adr/0030-uikit-operates-html-draws.md`
- Modify: `docs/adr/0027-html-panels-with-html-in-canvas.md` (Status: amended by 0030; its
  input-routing points superseded), `docs/specs/0009-agent-summary.md` (behaviors 2, 4 and
  acceptance criteria), `docs/specs/0008-palm-up-hand-panel.md` (pressed by finger in
  sessions), `docs/architecture.md` (html-panel draws only; ADR list to 0030)

**Interfaces:**

- Produces (`e2e/src/xr.ts`): `summaryWindow(page): Promise<{ position: Vec3; widthM:
  number; heightM: number } | null>` (parses the status line);
  `touchWithRightController(page, at: Vec3)` (moves the controller's tip just past `at`,
  toward the window, then back); `squeezeRightController(page, at)` /
  `releaseRightController` (existing grab helpers).

- [ ] **Step 1: Failing e2e test** `the summary window is closed, moved and resized by hand`: A asks on the 2D page, enters XR (`enterXR`), waits for `summary window: (`; touches ✕ (top-right corner from position and size) → `summary window: hidden`; asks again; squeezes at the window's centre-left and moves 0.2 m right → the x of the position grows by about 0.2; squeezes at the resize corner and pulls 0.1 m right → `widthM` about 0.5 and `[data-html-panel-content]`'s width about 600 px; A's page logs no errors (as `speech.spec.ts`).
- [ ] **Step 2:** `pnpm e2e tests/summary.spec.ts` against `pnpm dev` → FAIL (helpers missing).
- [ ] **Step 3:** Add the helpers; write the ADRs and the doc changes.
- [ ] **Step 4:** `pnpm check && pnpm test && pnpm e2e` → all pass.
- [ ] **Step 5:** Commit `test(e2e): the summary window by hand` and `docs: no rays; UIKit operates, HTML draws`.
