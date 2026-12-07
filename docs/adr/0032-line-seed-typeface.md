# 0032: LINE Seed JP everywhere

- Status: Accepted
- Date: 2026-12-08
- Related: ADR 0019 (web apps), ADR 0027 (HTML panels), ADR 0030 (UIKit operates, HTML draws)

## Context

Moxia looked different on every device: the web pages used each system's own fonts, the
caption and label sprites drew canvas text in a system font, the HTML panels used whatever
the page had, and UIKit drew in its bundled Inter, which has no Japanese glyphs. One
typeface across all four makes the product look the same in the browser and in the headset.

## Decision

- The typeface is LINE Seed JP (SIL Open Font License 1.1, © LY Corporation), at weights 400
  and 700. The licence text ships beside the font files (`fonts/OFL.txt`).
- **Web.** `packages/ui` imports Fontsource's `@fontsource/line-seed-jp` 400 and 700, which
  are WOFF2 files split by `unicode-range`, so a page loads only the slices its text needs.
  Moxia serves the files itself, with no third-party font host. A shared Vite plugin
  (`@moxia/ui/vite`) keeps WOFF2 only and emits `OFL.txt`. mr-web also preloads the Latin and
  kana slices.
- **Canvas.** A 2D canvas does not wait for a web font. Canvas text (`scene/canvas-font.ts`)
  waits for the font with a 3 s cap, then draws, and redraws when the font loads.
- **HTML panels.** A panel takes its first texture after the 400 and 700 weights have loaded
  (3 s cap), so the drawn image is never in a fallback font.
- **UIKit.** UIKit needs an MSDF atlas per font and has no fallback font. The build
  (`apps/mr-web/build/uikit-font/`) generates one atlas per weight from the font's TTF files
  and from the characters UIKit can be asked to draw: ASCII plus the characters of
  `ui-strings.ts` and the text in `public/ui/*.uikitml`. The output is cached by a hash of
  its inputs, regenerated in dev when a string changes, and written to `.uikit-font/`
  (git-ignored), served at `/fonts/uikit/`. The build fails if a character is missing from the
  font, or if the atlas does not fit one texture page (`ATLAS_OPTIONS` in `atlas.ts`). The
  font is set in code on each UIKit root (`scene/uikit-fonts.ts`), because UIKitML's
  `font-family` accepts only bundled families.
- **Labels stay English for now**, because Moxia is meant for international use. Japanese
  and English labels (i18n) come later; the atlas follows the strings, so it needs no font
  work then.

## Alternatives

- System fonts: different on every device, and a headset has few.
- A third-party font host (Google Fonts): another origin to trust and wait for, and a licence
  notice served by someone else.
- One full CJK atlas for UIKit: far more than one texture page; generated from the strings
  instead, the page stays small and a missing character fails the build.
- UIKit's runtime font generation from a font file (UIKitML `@font-face`): builds the atlas on
  the device each session.

## Consequences

- Every surface, web or MR, draws in the same typeface.
- A new UIKit label needs no manual step. A character the font lacks, or too many distinct
  characters for one page, fails the build; then change `ATLAS_OPTIONS` or the strings.
- Text drawn with UIKit is limited to the characters of its strings; what people or agents
  write stays HTML, which uses the full font (ADR 0030).
- `UI.sharedBy(name)` (`space-panels.ts`) puts a person's name into UIKit, so a name outside the
  atlas (Japanese, for example) shows placeholder glyphs, as it did with Inter and so not a
  regression; @handles (ASCII) and i18n will settle it.
- A first visit downloads the font slices it needs; a slow network shows a fallback for at
  most 3 s on the canvas and panels.

## Revisit when

- The labels become Japanese and English: check that the atlas still fits one page.
- UIKit loads fonts without a prebuilt atlas, or falls back to another font per glyph.
