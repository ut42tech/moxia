# One typeface everywhere (LINE Seed) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Web pages, HTML in the scene, canvas text and UIKit all use LINE Seed JP; UIKit labels become Japanese, with an atlas the build generates from the UI strings.

**Architecture:** `packages/ui` serves LINE Seed JP web fonts (Fontsource unicode-range WOFF2, weights 400/700) to every React app and to HTML panels. Canvas text waits for the font through one module. A Vite plugin in mr-web collects the characters UIKit can show and generates an MSDF atlas per weight in dev and build, cached by the charset's hash; the scene gives it to every UIKit root as `fontFamilies`.

**Tech Stack:** `@fontsource/line-seed-jp` 5.3.3, an MSDF generator (`@zappar/msdf-generator` 1.2.4 preferred; `msdf-bmfont` fallback), `@pmndrs/uikit` 1.0.78 via IWSDK, Vite+ plugins, Vitest, Playwright.

**Spec:** `docs/plans/2026-12-08-fonts-design.md` (approved 2026-12-08). Research: `.superpowers/fonts-research.md` in the main checkout (git-ignored; facts are restated here where tasks need them).

## Global Constraints

- Family name `LINE Seed JP`; weights 400 and 700 only; WOFF2 only for the web.
- No third-party font host; files served from Moxia's own static assets.
- UIKit charset = printable ASCII (U+0020–U+007E) ∪ every character in `apps/mr-web/src/scene/ui-strings.ts` string literals ∪ the text content of `apps/mr-web/public/ui/*.uikitml`. Derived mechanically; no hand-written character lists.
- One MSDF texture page per weight (UIKit throws otherwise).
- No manual step when a label changes: dev reload and `vp build` regenerate; atlases are not committed.
- OFL 1.1 text (© LY Corporation) beside the font source file and served with the fonts.
- UI copy in UIKit becomes Japanese; text a person or an agent writes stays in HTML/canvas.
- Every task ends with `pnpm check && pnpm test` green for the packages it touches.

## Review Focus

1. **A label using a character not in the atlas** (e.g. a new string added without a reload). Expected: the coverage test fails in `pnpm test`. → Task 4 test.
2. **A canvas sprite drawn before the font loads.** Expected: it is redrawn in LINE Seed once loaded. → Task 2 test.
3. **The atlas exceeding one page** as strings grow. Expected: the plugin fails the build with a clear message naming the charset size and texture size. → Task 4 test.
4. **First frame in mixed reality showing fallback text in an HTML panel.** Expected: the first texture is taken after the font loads. → Task 3 test.
5. **e2e tests finding UIKit buttons by English label.** Expected: tests follow the Japanese strings from `ui-strings.ts`, not copies. → Task 6.

---

### Task 1: Web fonts in packages/ui

**Files:** Modify `packages/ui/package.json` (`@fontsource/line-seed-jp@5.3.3`), `packages/ui/src/styles.css` (import 400 and 700 CSS, `--font-sans: 'LINE Seed JP', <current stack>`), `apps/mr-web/index.html` (preload the Latin and kana 400 slices the build emits, via a small Vite plugin or link tags resolved at build); add `packages/ui/fonts/OFL.txt`.

- [ ] **Step 1:** Implement; WOFF2 only (drop `.woff` from the imported CSS by importing Fontsource's woff2-only entry if present, else a local CSS that `@import`s the `unicode-range` faces with woff2 sources only).
- [ ] **Step 2:** `pnpm --filter @moxia/account-web build` and `@moxia/mr-web build`: `dist/` contains `line-seed-jp-*-400-normal.woff2` and `-700-`, no `.woff`; the built CSS sets `font-family` with `LINE Seed JP` first.
- [ ] **Step 3: Commit** `feat(ui): LINE Seed JP for the web apps`.

### Task 2: Canvas text waits for the font

**Files:** Create `apps/mr-web/src/scene/canvas-font.ts` (+ test); modify `caption-sprite.ts`, `head-sync.ts` (`nameLabel`).

**Interfaces — Produces:** `canvasFont(weight: 400 | 700, px: number): string` (e.g. `'700 32px "LINE Seed JP", sans-serif'`); `whenFontReady(font: string, text: string): Promise<void>` (wraps `document.fonts.load`); `onFontsLoaded(listener: () => void): () => void` (`document.fonts` `loadingdone`).

- [ ] **Step 1: Failing tests:** `canvasFont(700, 32)` exact string; `whenFontReady` calls `document.fonts.load(font, text)`; a sprite drawn before the font loads redraws when `loadingdone` fires (fake `document.fonts`).
- [ ] **Step 2–4:** FAIL → implement; sprites draw with `canvasFont`, and re-render their canvas on `onFontsLoaded` → PASS. **Commit** `feat(mr-web): canvas text in LINE Seed, redrawn once loaded`.

### Task 3: HTML panels take their first texture after the font

**Files:** Modify `apps/mr-web/src/html-panel/` where a panel's texture is first used (read `canvas-host.ts` / `html-content.ts`), + test.

- [ ] **Step 1: Failing test:** the first texture upload for a panel waits for `whenFontReady('400 16px "LINE Seed JP"', <panel text>)` (fake fonts that resolve later: no upload before resolve).
- [ ] **Step 2–4:** FAIL → implement → PASS. Note in the report whether a later font load triggers a repaint (checked in the browser in Task 6). **Commit** `feat(mr-web): HTML panels wait for LINE Seed`.

### Task 4: The UIKit atlas, generated by the build

**Files:** Create `apps/mr-web/build/uikit-font/charset.ts` (+ test), `apps/mr-web/build/uikit-font/plugin.ts` (+ test), `apps/mr-web/build/uikit-font/fonts/LINESeedJP-{Regular,Bold}.ttf` and `OFL.txt` (from a pinned source: the Google Fonts `ofl/lineseedjp` files or `@fontpkg/line-seed-jp-ttf`; record the source and version in a README beside them); modify `apps/mr-web/vite.config.ts`, `apps/mr-web/package.json` (generator dependency), `.gitignore` (generated output and cache).

**Interfaces — Produces:**

- `collectCharset(sources: { uiStrings: string; uikitml: string[] }): string` — sorted unique characters: printable ASCII ∪ characters inside string literals of `ui-strings.ts` (parse with the TypeScript compiler API or a literal-aware tokenizer, not a regex over the whole file) ∪ text nodes of the `.uikitml` documents.
- `uikitFont(): Plugin` — on `buildStart` (dev and build) computes the charset, and if `hash(charset + generator version + font files)` differs from the cache, generates `line-seed-400.json`/`line-seed-700.json` with one page each (inline or sibling texture), served at `/fonts/uikit/` in dev and emitted to `dist/fonts/uikit/` in build. Watches `ui-strings.ts` and `public/ui/*.uikitml` in dev and regenerates on change.
- Fails the build with `UIKit atlas needs N glyphs and does not fit one <W>×<H> page; raise textureSize or lower fontSize` when it does not fit.

- [ ] **Step 1: Failing tests:** `collectCharset` includes ASCII, each character of a Japanese literal, a template literal's static parts, `.uikitml` text, and excludes identifiers/comments; the plugin regenerates only when the hash changes (generator stubbed); the over-capacity error message.
- [ ] **Step 2: Failing coverage test** `apps/mr-web/src/scene/ui-strings.coverage.test.ts`: every character of every UI string is in the generated atlas's `chars` (reads the dev output; generates it if missing).
- [ ] **Step 3–5:** FAIL → implement → PASS; `pnpm --filter @moxia/mr-web build` emits both atlases; record glyph count and texture size in the report. **Commit** `feat(mr-web): a UIKit LINE Seed atlas the build generates from the UI strings`.

### Task 5: UIKit uses LINE Seed

**Files:** Modify where UIKit documents load (`user-window.ts`, `space-panels.ts`, `palm-button.ts` — each root), `public/ui/*.uikitml` (`font-family: line-seed`), a small `scene/uikit-fonts.ts` exporting the `fontFamilies` value (`{ 'line-seed': { normal: '/fonts/uikit/line-seed-400.json', bold: '/fonts/uikit/line-seed-700.json' } }` with UIKit's weight keys matching the uikitml `font-weight` values 600/700 mapped to the 700 atlas).

- [ ] **Step 1:** Implement: set `fontFamilies` on each UIKit root when its document is ready; markup uses `font-family: line-seed`.
- [ ] **Step 2:** `pnpm --filter @moxia/mr-web test`, then local `pnpm e2e` (all pass, still English labels at this point). **Commit** `feat(mr-web): UIKit in LINE Seed`.

### Task 6: Japanese UI strings

**Files:** Modify `apps/mr-web/src/scene/ui-strings.ts` (Japanese copy, short enough for the current layouts), `public/ui/*.uikitml` placeholder text, e2e tests that locate UIKit text (import the strings from `ui-strings.ts` instead of literals where they do).

- [ ] **Step 1:** Translate; keep `ui-strings.ts` the only place copy lives.
- [ ] **Step 2:** `pnpm test` (coverage test passes after the dev regenerate), local `pnpm e2e`, and emulator screenshots of the window (each page), a shared panel with its confirmation card, the palm button, a name above a head and a caption — saved for the PR. **Commit** `feat(mr-web): Japanese labels in UIKit`.

### Task 7: Docs

**Files:** Create `docs/adr/0032-line-seed-typeface.md` (typeface, web delivery, canvas, the generated UIKit atlas, license); modify ADR 0030 (UIKit labels are Japanese now; dynamic text still HTML), spec 0010 (Japanese labels), `apps/mr-web/AGENTS.md` (how the atlas is generated and where), `README.md` if it lists fonts.

- [ ] Write; `pnpm check`. **Commit** `docs: LINE Seed everywhere (ADR 0032)`.
