/** Vite plugins for the web fonts the React apps and mr-web share (LINE Seed JP). */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite-plus';

// Fontsource lists `src: url(x.woff2) format('woff2'), url(x.woff) format('woff')` and has no
// woff2-only entry. Every browser we target reads WOFF2, so the .woff source is dropped.
const WOFF_SOURCE = /,\s*url\([^)]*\)\s*format\((['"])woff\1\)/g;

/** The CSS with each `@font-face` source that is `format('woff')` removed. */
export function keepWoff2Only(css: string): string {
  return css.replace(WOFF_SOURCE, '');
}

const OFL = fileURLToPath(new URL('../fonts/OFL.txt', import.meta.url));

/**
 * LINE Seed JP from `@fontsource/line-seed-jp`, imported in `styles.css`: WOFF2 only, and its
 * licence (SIL OFL 1.1) written to `fonts/OFL.txt` beside the font files in the build.
 */
export function lineSeedFonts(): Plugin {
  return {
    name: 'moxia:line-seed-fonts',
    enforce: 'post',
    transform(code, id) {
      if (!id.split('?')[0]?.endsWith('.css') || !code.includes('LINE Seed JP')) return;
      return { code: keepWoff2Only(code), map: null };
    },
    generateBundle(_options, bundle) {
      // In a build the CSS is final only here, and the .woff files were emitted as assets
      // before the sources were dropped, so drop the sources again and the files with them.
      for (const [fileName, item] of Object.entries(bundle)) {
        if (/line-seed-jp-.*\.woff$/.test(fileName)) delete bundle[fileName];
        else if (
          item.type === 'asset' &&
          fileName.endsWith('.css') &&
          typeof item.source === 'string'
        ) {
          item.source = keepWoff2Only(item.source);
        }
      }
      this.emitFile({
        type: 'asset',
        fileName: 'fonts/OFL.txt',
        source: readFileSync(OFL, 'utf8'),
      });
    },
  };
}

// Fontsource names its slices by Unicode range: `latin` covers Latin letters and digits, and
// `119` covers kana and Japanese punctuation. The file names carry a build hash, so the preload
// links are written from the emitted bundle. The text on the first screen needs these two; the
// kanji slices load by unicode-range as the page asks for them.
const PRELOADED_SLICES = /line-seed-jp-(latin|119)-400-normal-[\w-]+\.woff2$/;

/** `<link rel="preload">` for the Latin and kana 400 slices, in a page built with the fonts. */
export function preloadLineSeed(): Plugin {
  return {
    name: 'moxia:preload-line-seed',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        return Object.keys(ctx.bundle ?? {})
          .filter((fileName) => PRELOADED_SLICES.test(fileName))
          .map((fileName) => ({
            tag: 'link',
            attrs: {
              rel: 'preload',
              as: 'font',
              type: 'font/woff2',
              crossorigin: '',
              href: `./${fileName}`,
            },
            injectTo: 'head' as const,
          }));
      },
    },
  };
}
