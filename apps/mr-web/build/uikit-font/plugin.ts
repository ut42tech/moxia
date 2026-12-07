/**
 * The UIKit atlas, made by the build: LINE Seed JP's glyphs for every character UIKit can be
 * asked to draw (see `collectCharset`), regenerated whenever a UI string changes, so a new
 * label never needs a manual step. The output is cached by the hash of what it is made from.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import type { Plugin, ResolvedConfig } from 'vite-plus';
import { ATLAS_OPTIONS, GENERATOR_VERSION, generateAtlas } from './atlas';
import { collectCharset } from './charset';

const FONTS = new URL('./fonts/', import.meta.url);

/** UIKit's font weights, each from its own TrueType file. */
const WEIGHTS = { 400: 'LINESeedJP-Regular.ttf', 700: 'LINESeedJP-Bold.ttf' } as const;

/** Where the atlases go, relative to the app root (git-ignored). */
export const OUT_DIR = '.uikit-font';

/** Where the page fetches them: `/fonts/uikit/` in dev and in `dist/`. */
const PUBLIC_DIR = 'fonts/uikit';

/** The modules whose string literals UIKit draws: the labels, and the Status page's texts. */
const STRING_MODULES = ['src/scene/ui-strings.ts', 'src/room/panel-text.ts'];
const UIKITML_DIR = 'public/ui';

/** The generator's own source: a change to it invalidates the cache without a version bump. */
const SOURCES = ['atlas.ts', 'charset.ts', 'plugin.ts'];

type Generate = typeof generateAtlas;

/** The atlas file of a weight, e.g. `line-seed-400.json`. */
export function atlasFile(weight: keyof typeof WEIGHTS): string {
  return `line-seed-${weight}.json`;
}

const ATLAS_FILES = Object.keys(WEIGHTS).map((w) => atlasFile(Number(w) as keyof typeof WEIGHTS));

/**
 * Writes both weights' atlases to `<root>/.uikit-font/` unless the ones there were made from
 * the same charset, generator, options and font files. Returns whether it generated them.
 */
export async function ensureAtlases(options: {
  root: string;
  generate?: Generate;
}): Promise<boolean> {
  const { root, generate = generateAtlas } = options;
  const outDir = join(root, OUT_DIR);
  const charset = collectCharset({
    modules: STRING_MODULES.map((file) => readFileSync(join(root, file), 'utf8')),
    uikitml: uikitmlFiles(root).map((file) => readFileSync(file, 'utf8')),
  });
  const fonts = Object.entries(WEIGHTS).map(
    ([weight, file]) => [Number(weight), readFileSync(new URL(file, FONTS))] as const,
  );

  const hash = createHash('sha256');
  hash.update(JSON.stringify({ charset, GENERATOR_VERSION, ATLAS_OPTIONS }));
  for (const [, data] of fonts) hash.update(data);
  for (const file of SOURCES) hash.update(readFileSync(new URL(file, import.meta.url)));
  const key = hash.digest('hex');

  const hashFile = join(outDir, 'hash');
  const upToDate =
    existsSync(hashFile) &&
    readFileSync(hashFile, 'utf8') === key &&
    ATLAS_FILES.every((file) => existsSync(join(outDir, file)));
  if (upToDate) return false;

  const started = performance.now();
  const atlases = [];
  for (const [weight, data] of fonts) {
    atlases.push([weight, await generate(data, charset)] as const);
  }
  mkdirSync(outDir, { recursive: true });
  for (const [weight, atlas] of atlases) {
    writeFileSync(join(outDir, atlasFile(weight as keyof typeof WEIGHTS)), JSON.stringify(atlas));
  }
  writeFileSync(hashFile, key);
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  console.info(`[uikit-font] ${Array.from(charset).length} glyphs × 2 weights in ${seconds} s`);
  return true;
}

function uikitmlFiles(root: string): string[] {
  const dir = join(root, UIKITML_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.uikitml'))
    .sort()
    .map((name) => join(dir, name));
}

/**
 * Generates the UIKit atlases at the start of `vp dev` and `vp build`, serves them at
 * `/fonts/uikit/` in dev (regenerating when a string module or a `.uikitml` changes) and
 * emits them, with the font's licence, to `dist/fonts/uikit/`.
 */
export function uikitFont(options: { generate?: Generate } = {}): Plugin {
  let config: Pick<ResolvedConfig, 'root' | 'command'>;
  // One generation at a time: a save during a generation queues the next one.
  let pending: Promise<boolean> = Promise.resolve(false);
  // Why the last generation failed, for the dev server's answers; cleared by a good one.
  let failure: string | undefined;
  const ensure = () => {
    pending = pending
      .catch(() => false)
      .then(() => ensureAtlases({ root: config.root, ...options }))
      .then(
        (generated) => {
          failure = undefined;
          return generated;
        },
        (error: unknown) => {
          failure = error instanceof Error ? error.message : String(error);
          throw error;
        },
      );
    return pending;
  };

  return {
    name: 'moxia:uikit-font',
    configResolved(resolved) {
      config = resolved;
    },
    async buildStart() {
      // A build stops on the error; the dev server stays up and answers requests with it.
      if (config.command === 'build') await ensure();
      else await ensure().catch((error: unknown) => console.error(`[uikit-font] ${String(error)}`));
    },
    configureServer(server) {
      const outDir = join(config.root, OUT_DIR);
      server.middlewares.use(`/${PUBLIC_DIR}`, (req, res, next) => {
        const name = basename(req.url?.split('?')[0] ?? '');
        if (ATLAS_FILES.includes(name)) {
          const file = join(outDir, name);
          if (failure !== undefined || !existsSync(file)) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            res.end(
              `[uikit-font] ${name} is not available: ${failure ?? 'it was not generated'}. ` +
                'Fix the cause, then save a UI string or a .uikitml file to regenerate.',
            );
            return;
          }
          res.setHeader('Content-Type', 'application/json');
          res.end(readFileSync(file));
        } else if (name === 'OFL.txt') {
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end(readFileSync(new URL('OFL.txt', FONTS)));
        } else {
          next();
        }
      });

      const modules = STRING_MODULES.map((file) => resolve(config.root, file));
      const uikitmlDir = resolve(config.root, UIKITML_DIR);
      server.watcher.add([...modules, uikitmlDir]);
      const onChange = (file: string) => {
        const relevant =
          modules.includes(file) || (file.startsWith(uikitmlDir) && file.endsWith('.uikitml'));
        if (!relevant) return;
        ensure().then(
          (generated) => {
            if (generated) server.ws.send({ type: 'full-reload' });
          },
          (error: unknown) => server.config.logger.error(`[uikit-font] ${String(error)}`),
        );
      };
      server.watcher.on('change', onChange);
      server.watcher.on('add', onChange);
      server.watcher.on('unlink', onChange);
    },
    generateBundle() {
      if (config.command !== 'build') return;
      const outDir = join(config.root, OUT_DIR);
      for (const name of ATLAS_FILES) {
        this.emitFile({
          type: 'asset',
          fileName: `${PUBLIC_DIR}/${name}`,
          source: readFileSync(join(outDir, name), 'utf8'),
        });
      }
      this.emitFile({
        type: 'asset',
        fileName: `${PUBLIC_DIR}/OFL.txt`,
        source: readFileSync(new URL('OFL.txt', FONTS), 'utf8'),
      });
    },
  };
}
