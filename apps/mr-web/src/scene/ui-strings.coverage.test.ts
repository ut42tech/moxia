// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vite-plus/test';
import { atlasFile, ensureAtlases, OUT_DIR } from '../../build/uikit-font/plugin';
import { panelText } from '../room/panel-text';
import type { StatusInput } from '../room/room-status';
import { UI } from './ui-strings';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** Every string in `UI`; a function's static text with an empty argument. */
function uiTexts(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (typeof value === 'function') return [String((value as (arg: string) => unknown)(''))];
  if (value && typeof value === 'object') return Object.values(value).flatMap(uiTexts);
  return [];
}

/** Every text the Status page draws, over each state its input can be in. */
function statusTexts(): string[] {
  const base = { uuid: null, participants: null, hello: null } as unknown as StatusInput;
  const inputs: StatusInput[] = [
    base,
    { ...base, hello: new Error('x'), participants: [] },
    ...(['local', 'pending', 'aligned'] as const).map((alignment) => ({ ...base, alignment })),
    ...(['on', 'off', 'unavailable'] as const).flatMap((mic) =>
      [true, false].map((depth) => ({ ...base, alignment: 'aligned' as const, mic, depth })),
    ),
  ];
  return inputs.flatMap((input) => Object.values(panelText(input)));
}

// A guard against the build plugin being bypassed: the atlas UIKit loads (generated here if
// missing, as `vp dev` would) has a glyph for every character of every UI string.
test(
  'the UIKit atlas has every character of the UI and status strings',
  { timeout: 120_000 },
  async () => {
    await ensureAtlases({ root: ROOT });
    const needed = new Set(Array.from([...uiTexts(UI), ...statusTexts()].join('')));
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
  },
);
