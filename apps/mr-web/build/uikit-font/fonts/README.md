# LINE Seed JP (TrueType)

The font files the UIKit atlas is generated from (`../plugin.ts`). The web pages use the
same typeface as WOFF2 from `@fontsource/line-seed-jp` (`packages/ui`); the atlas generator
(msdfgen) reads only TrueType, so these two weights are kept here.

- `LINESeedJP-Regular.ttf` (400) and `LINESeedJP-Bold.ttf` (700), version 1.016.
- Source: Google Fonts, `ofl/lineseedjp` at commit
  [`50f6edd14f3b6b4c4f56ae2ac86f4715554dd4d6`](https://github.com/google/fonts/tree/50f6edd14f3b6b4c4f56ae2ac86f4715554dd4d6/ofl/lineseedjp)
  (built upstream from [line/seed](https://github.com/line/seed) `ea7a320`).
- SHA-256:
  - `LINESeedJP-Regular.ttf` `5bd423688e032442b377e14687a629e7b2429998c10b9b06936537e7263493a5`
  - `LINESeedJP-Bold.ttf` `53490f437af892d2ae7cf3bdc5ebef9db33ded119d2a53a6d447ac451d61fbd7`
- License: SIL Open Font License 1.1, © LY Corporation (`OFL.txt`, from the same commit). No
  Reserved Font Name. The build ships `OFL.txt` with the generated atlases.

Not from npm: the only npm package with these TTFs (`@fontpkg/line-seed-jp-ttf`) is an older
version (1.007) under another family name, without the licence text or a real source
repository.
