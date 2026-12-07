# One typeface everywhere: LINE Seed — design

- Date: 2026-12-08
- Status: Approved (2026-12-08)
- Related: ADR 0019 (web apps), ADR 0027 and 0030 (HTML drawn in the scene, UIKit operates),
  spec 0010 (the user window), `packages/ui/src/styles.css`, `apps/mr-web/src/scene/ui-strings.ts`

## Intent

Moxia looks different on every device today: the web pages use each system's own fonts
(Hiragino on a Mac, something else on a phone and on the Quest), canvas text uses
`sans-serif`, and UIKit uses its bundled Inter. Moxia should have one typeface, so its
pages, its panels in mixed reality, screenshots and figures look like one product. The
typeface is **LINE Seed JP** (Japanese and Latin in one family).

UIKit's labels stay English (they appear in slides and demos for an international
conference); text people and agents write, such as summaries, stays Japanese. This work
changes only the typeface. Making the UI bilingual (Japanese and English) is a later task;
the generated UIKit atlas already covers whatever characters the strings use, so it needs
no font work then.

## Goals

1. **Web pages** (account-web, the console, mr-web's flat pages) and **HTML drawn in the
   scene** (summary, captions, gallery content) use LINE Seed JP, weights 400 and 700.
2. **Canvas text** (names above heads, caption sprites) uses LINE Seed JP and is redrawn
   once the font has loaded, so it never stays in a fallback font.
3. **UIKit** uses LINE Seed for every label. Its font atlas holds exactly the characters
   UIKit can show: printable ASCII plus every character in the UI strings. The labels stay
   English (decided 2026-12-08); a later i18n task adds Japanese.
4. The font files are served by Moxia itself (no third-party font host), with the SIL Open
   Font License next to them.

## Non-goals

- Weights other than 400 and 700.
- Arbitrary Japanese text in UIKit. What a person or an agent writes (captions, summaries,
  names in other scripts) is drawn by HTML or canvas, as today.

## Anti-goals

- No large atlas of all common kanji in UIKit (a 2048² texture per weight, about 16 MB of
  GPU memory each, is too heavy on the Quest).
- No hand-picked character lists. The UIKit charset is derived mechanically from the UI
  strings, so a new label cannot miss a glyph silently.
- No layout shift that leaves text in a fallback font in mixed reality.

## Constraints and facts (from the research, 2026-12-08)

- LINE Seed is under the SIL OFL 1.1 (© LY Corporation), with no reserved font name;
  bundling, subsetting and converting it in this MIT repository is allowed, with the
  license text kept beside the font files.
- `@fontsource/line-seed-jp` 5.3.3 has weights 100/400/700/800, each split into about 120
  unicode-range WOFF2 slices; a browser downloads only the slices a page's characters need.
- A 2D canvas does not wait for a web font: text must be drawn after
  `document.fonts.load(font, text)` and redrawn when fonts finish loading.
- UIKit (@pmndrs/uikit 1.0.78) takes fonts as `fontFamilies` (BMFont JSON with an MSDF
  atlas). An atlas must be a single texture page. There is no fallback font: a missing
  glyph draws a placeholder. UIKitML's own `@font-face` builds the atlas on the device from
  a TTF at runtime, which is too slow on the Quest; the atlas is built ahead of time.
- Account names are becoming @handles in ASCII (decided 2026-12-08; its own spec). Names
  shown in UIKit ("Shared by …") are then covered by the ASCII part of the atlas.

## Approaches

| Approach                                                               | Trade-off                                                                                                                         |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| A. UIKit keeps English labels, with a Latin-only LINE Seed atlas       | Smallest atlas (about 100 KB per weight), one typeface; UIKit stays English                                                       |
| **B. UIKit atlas = ASCII + the characters of the UI strings** (chosen) | Japanese UIKit labels in a small atlas (a few hundred glyphs); the atlas is rebuilt when the strings change, which the build does |
| C. UIKit atlas with all common kanji                                   | Any Japanese in UIKit, but too much GPU memory on the Quest                                                                       |

The user chose **B** on 2026-12-08.

## Design

- **Shared CSS.** `packages/ui` imports `@fontsource/line-seed-jp` 400 and 700 and sets
  `--font-sans: 'LINE Seed JP', <current system stack>`; every React app and the HTML panels
  inherit it. Only WOFF2 is emitted. The Latin and kana slices are preloaded on mr-web's page
  (the slices a first frame needs).
- **HTML in the scene.** A panel's first texture is taken after
  `document.fonts.load('400 16px "LINE Seed JP"', text)` for its content; a later font load
  repaints through the normal paint event (checked once in the browser).
- **Canvas.** One small module, `scene/canvas-font.ts`, gives the font string and a
  `whenReady(text)` promise. Sprites draw after it, and redraw on `document.fonts`
  `loadingdone`.
- **UIKit atlas, generated by the build — never by hand.** A Vite plugin in mr-web
  collects the characters UIKit can show (printable ASCII, every string in
  `ui-strings.ts`, and the static text in `public/ui/*.uikitml`) and generates one MSDF
  atlas per weight from LINE Seed JP's font file, in `vp dev` and in `vp build` alike. Adding
  or changing a label is just editing the string: the next dev reload or build regenerates
  the atlas, so nobody runs a command or commits an atlas. The output is cached by the
  charset's hash, so unchanged strings cost nothing. The font source file (TTF) for the
  generator comes from a pinned package or is committed once with its license; the
  generator is an existing one (`@zappar/msdf-generator` or `msdf-bmfont`, chosen by the
  builder). A test still fails if a UI string has a character the atlas lacks, as a guard
  against the plugin being bypassed. The scene sets `fontFamilies` once on each UIKit root,
  and the `.uikitml` styles use that family. (Revised 2026-12-08: the user asked that new
  characters never need a manual step.)
- **UI strings stay English** (user, 2026-12-08). i18n (Japanese and English) is a later
  task; the atlas follows the strings automatically then.
- **License.** `OFL.txt` (LY Corporation) beside the font source file and served with the
  generated atlases and the web fonts.

## Testing

- Unit: the charset test above; `canvas-font` waits for the font and asks for a redraw.
- End-to-end: existing tests pass; one screenshot of the window, a
  shared panel, a name above a head and a caption in the emulator, compared by eye once.
- On the Quest: the window and panels in LINE Seed, no placeholder glyphs, frame rate as
  before.

## Left to the builder

- The generator and its parameters (font size, distance range, texture size), within one
  texture page per weight.
- How `fontFamilies` is set on UIKitML roots (the research could not confirm a markup way;
  setting it on the root component in code is the expected way).
- The exact Japanese copy of each label, kept short enough for the existing layouts.
