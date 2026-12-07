// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vite-plus/test';
import { atlasFile, ensureAtlases, OUT_DIR } from '../../build/uikit-font/plugin';
import { UI } from './ui-strings';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** Every string in `UI`; a function's static text with an empty argument. */
function uiTexts(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (typeof value === 'function') return [String((value as (arg: string) => unknown)(''))];
  if (value && typeof value === 'object') return Object.values(value).flatMap(uiTexts);
  return [];
}

// A guard against the build plugin being bypassed: the atlas UIKit loads (generated here if
// missing, as `vp dev` would) has a glyph for every character of every UI string.
test('the UIKit atlas has every character of the UI strings', { timeout: 120_000 }, async () => {
  await ensureAtlases({ root: ROOT });
  const needed = new Set(Array.from(uiTexts(UI).join('')));
  for (const weight of [400, 700] as const) {
    const atlas = JSON.parse(readFileSync(`${ROOT}${OUT_DIR}/${atlasFile(weight)}`, 'utf8')) as {
      chars: { char: string }[];
    };
    const have = new Set(atlas.chars.map((c) => c.char));
    expect(
      [...needed].filter((ch) => !have.has(ch)),
      `missing in weight ${weight}`,
    ).toEqual([]);
  }
});
