// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vite-plus/test';
import { generateAtlas, packGlyphs } from './atlas';

const REGULAR = readFileSync(new URL('./fonts/LINESeedJP-Regular.ttf', import.meta.url));

describe('packGlyphs', () => {
  test('places glyphs left to right in rows, inside the page', () => {
    const places = packGlyphs(
      [
        { width: 40, height: 30 },
        { width: 40, height: 20 },
        { width: 40, height: 30 },
      ],
      [100, 100],
      4,
    );
    expect(places).toEqual([
      { x: 0, y: 0 },
      { x: 44, y: 0 },
      { x: 0, y: 34 },
    ]);
  });

  test('fails when the glyphs do not fit one page', () => {
    const boxes = Array.from({ length: 10 }, () => ({ width: 40, height: 40 }));
    expect(() => packGlyphs(boxes, [100, 100], 4)).toThrow(
      'UIKit atlas needs 10 glyphs and does not fit one 100×100 page; raise textureSize or lower fontSize in ATLAS_OPTIONS (apps/mr-web/build/uikit-font/atlas.ts)',
    );
  });
});

describe('generateAtlas', () => {
  test('makes a one-page MSDF BMFont with every character', async () => {
    const font = await generateAtlas(REGULAR, 'A あ');
    expect(font.pages).toHaveLength(1);
    expect(font.pages[0]).toMatch(/^data:image\/png;base64,iVBORw0KGgo/);
    expect(font.common.pages).toBe(1);
    expect(font.distanceField).toEqual({ fieldType: 'msdf', distanceRange: 4 });
    expect(font.chars.map((c) => c.id)).toEqual([0x41, 0x20, 0x3042]);
    expect(font.chars.every((c) => c.page === 0)).toBe(true);
  });

  test('fails on a character the font does not have', async () => {
    await expect(generateAtlas(REGULAR, 'A\u{1F600}')).rejects.toThrow(/U\+1F600/);
  });
});
