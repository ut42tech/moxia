/**
 * An MSDF atlas in the BMFont JSON UIKit reads, made in Node with msdfgen's WebAssembly build
 * from `@zappar/msdf-generator`. That package's own entry needs a browser (a worker, a canvas),
 * so this drives its WebAssembly module directly with the same layout and JSON as its
 * generator, and adds what a build needs: a single-page check and a PNG encoder.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

// The package exports its .wasm file but neither its package.json nor the module that loads
// the .wasm; both are found from the .wasm's path.
const WASM = createRequire(import.meta.url).resolve('@zappar/msdf-generator/msdfgen_wasm.wasm');

/** The generator's version, part of the cache key. */
export const GENERATOR_VERSION: string = (
  JSON.parse(readFileSync(join(dirname(WASM), '../package.json'), 'utf8')) as { version: string }
).version;

/**
 * Glyph size in the atlas and the page it must fit. 44 and 4 are what UIKit's bundled Inter
 * uses. A 1024 × 1024 page holds about 400 Japanese glyphs.
 */
export const ATLAS_OPTIONS = {
  fontSize: 44,
  textureSize: [1024, 1024] as const,
  fieldRange: 4,
  padding: 4,
};

export type AtlasOptions = typeof ATLAS_OPTIONS;

export type BMFontChar = {
  id: number;
  index: number;
  char: string;
  width: number;
  height: number;
  xoffset: number;
  yoffset: number;
  xadvance: number;
  chnl: number;
  x: number;
  y: number;
  page: number;
};

/** The BMFont JSON UIKit's `fontFamilies` takes, with its one page inlined as a PNG. */
export type BMFont = {
  pages: [string];
  chars: BMFontChar[];
  info: {
    face: string;
    size: number;
    bold: number;
    italic: number;
    charset: string[];
    unicode: number;
    stretchH: number;
    smooth: number;
    aa: number;
    padding: number[];
    spacing: number[];
    outline: number;
  };
  common: {
    lineHeight: number;
    base: number;
    scaleW: number;
    scaleH: number;
    pages: number;
    packed: number;
    alphaChnl: number;
    redChnl: number;
    greenChnl: number;
    blueChnl: number;
  };
  distanceField: { fieldType: 'msdf'; distanceRange: number };
  kernings: { first: number; second: number; amount: number }[];
};

type Box = { width: number; height: number };
type Place = { x: number; y: number };

/**
 * Shelf packing, left to right in rows, as `@zappar/msdf-generator` packs. Throws when the
 * boxes do not fit one page (UIKit loads exactly one).
 */
export function packGlyphs(
  boxes: Box[],
  textureSize: readonly [number, number],
  padding: number,
): Place[] {
  const [width, height] = textureSize;
  const places: Place[] = [];
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  for (const box of boxes) {
    if (x + box.width > width) {
      x = 0;
      y += rowHeight + padding;
      rowHeight = 0;
    }
    if (box.width > width || y + box.height > height) {
      throw new Error(
        `UIKit atlas needs ${boxes.length} glyphs and does not fit one ${width}×${height} page; ` +
          'raise textureSize or lower fontSize',
      );
    }
    places.push({ x, y });
    x += box.width + padding;
    rowHeight = Math.max(rowHeight, box.height);
  }
  return places;
}

/** The parts of msdfgen's WebAssembly module (embind) this uses. */
type Shape = { advance: number; left: number; bottom: number; right: number; top: number };
type MsdfFont = {
  loadFromMemory(data: ByteVector): boolean;
  getMetrics(): { emSize: number; ascender: number; descender: number; lineHeight: number };
  getFontProperties(): { name: string; weight: number; italic: boolean; bold: boolean };
  getGlyphShape(unicode: number): Shape;
  generateMSDFWithOverlapFix(
    unicode: number,
    width: number,
    height: number,
    range: number,
    translateX: number,
    translateY: number,
    scale: number,
  ): { width: number; height: number; data: ByteVector };
  getKerning(first: number, second: number): number;
  delete(): void;
};
type ByteVector = {
  push_back(value: number): void;
  get(index: number): number | undefined;
  delete(): void;
};
type MsdfModule = {
  Font: new () => MsdfFont;
  VectorUnsignedChar: new () => ByteVector;
};

let msdfModule: Promise<MsdfModule> | undefined;

function loadModule(): Promise<MsdfModule> {
  msdfModule ??= (async () => {
    const { default: create } = (await import(
      pathToFileURL(join(dirname(WASM), 'msdfgen_wasm.js')).href
    )) as { default: (config: { wasmBinary: Uint8Array }) => Promise<MsdfModule> };
    return create({ wasmBinary: readFileSync(WASM) });
  })();
  return msdfModule;
}

const WHITESPACE = /\s/u;

/** An MSDF atlas of `charset` from a TrueType font, in one page. */
export async function generateAtlas(
  fontData: Uint8Array,
  charset: string,
  options: AtlasOptions = ATLAS_OPTIONS,
): Promise<BMFont> {
  const msdf = await loadModule();
  const font = new msdf.Font();
  try {
    const bytes = new msdf.VectorUnsignedChar();
    for (const byte of fontData) bytes.push_back(byte);
    const loaded = font.loadFromMemory(bytes);
    bytes.delete();
    if (!loaded) throw new Error('msdfgen could not read the font file');
    return render(font, Array.from(new Set(charset)), options);
  } finally {
    font.delete();
  }
}

function render(font: MsdfFont, chars: string[], options: AtlasOptions): BMFont {
  const { fontSize, textureSize, fieldRange, padding } = options;
  const metrics = font.getMetrics();
  const properties = font.getFontProperties();
  const scale = fontSize / metrics.emSize;
  const baseline = metrics.ascender * scale;
  const pad = Math.floor(fieldRange / 2);

  const glyphs = chars.map((char) => {
    const unicode = char.codePointAt(0)!;
    const shape = font.getGlyphShape(unicode);
    if (shape.advance === 0 && !WHITESPACE.test(char)) {
      const code = unicode.toString(16).toUpperCase().padStart(4, '0');
      throw new Error(`${properties.name} has no glyph for "${char}" (U+${code})`);
    }
    const left = Math.floor(shape.left * scale);
    const bottom = Math.floor(shape.bottom * scale);
    const right = Math.ceil(shape.right * scale);
    const top = Math.ceil(shape.top * scale);
    return {
      char,
      unicode,
      shape,
      left,
      top,
      width: right - left + pad * 2,
      height: top - bottom + pad * 2,
    };
  });
  const places = packGlyphs(glyphs, textureSize, padding);

  const [pageWidth, pageHeight] = textureSize;
  const pixels = new Uint8Array(pageWidth * pageHeight * 4);
  const chars_: BMFontChar[] = glyphs.map((glyph, index) => {
    const { x, y } = places[index]!;
    const { shape, width, height } = glyph;
    const translateX = 0.5 * (width / scale - (shape.right - shape.left)) - shape.left;
    const rawTranslateY = 0.5 * (height / scale - (shape.top - shape.bottom)) - shape.bottom;
    const translateY = Math.round(rawTranslateY * scale) / scale;
    const field = font.generateMSDFWithOverlapFix(
      glyph.unicode,
      width,
      height,
      fieldRange,
      translateX,
      translateY,
      scale,
    );
    for (let py = 0; py < height; py++) {
      for (let px = 0; px < width; px++) {
        const from = (py * width + px) * 3;
        const to = ((y + py) * pageWidth + (x + px)) * 4;
        pixels[to] = field.data.get(from) ?? 0;
        pixels[to + 1] = field.data.get(from + 1) ?? 0;
        pixels[to + 2] = field.data.get(from + 2) ?? 0;
        pixels[to + 3] = 255;
      }
    }
    field.data.delete();
    return {
      id: glyph.unicode,
      index,
      char: glyph.char,
      width,
      height,
      xoffset: glyph.left - pad,
      yoffset: baseline - glyph.top - pad,
      xadvance: shape.advance * scale,
      chnl: 15,
      x,
      y,
      page: 0,
    };
  });

  const kernings: BMFont['kernings'] = [];
  for (const first of glyphs) {
    for (const second of glyphs) {
      const amount = font.getKerning(first.unicode, second.unicode) * scale;
      if (amount !== 0) kernings.push({ first: first.unicode, second: second.unicode, amount });
    }
  }

  return {
    pages: [`data:image/png;base64,${encodePng(pixels, pageWidth, pageHeight).toString('base64')}`],
    chars: chars_,
    info: {
      face: properties.name,
      size: fontSize,
      bold: properties.bold ? 1 : 0,
      italic: properties.italic ? 1 : 0,
      charset: chars,
      unicode: 1,
      stretchH: 100,
      smooth: 1,
      aa: 1,
      padding: [pad, pad, pad, pad],
      spacing: [0, 0],
      outline: 0,
    },
    common: {
      lineHeight: metrics.lineHeight * scale,
      base: baseline,
      scaleW: pageWidth,
      scaleH: pageHeight,
      pages: 1,
      packed: 0,
      alphaChnl: 0,
      redChnl: 0,
      greenChnl: 0,
      blueChnl: 0,
    },
    distanceField: { fieldType: 'msdf', distanceRange: fieldRange },
    kernings,
  };
}

/** An 8-bit RGBA PNG (no canvas in Node). */
function encodePng(rgba: Uint8Array, width: number, height: number): Buffer {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let row = 0; row < height; row++) {
    // Each scanline starts with its filter type, 0 (none).
    raw.set(rgba.subarray(row * stride, (row + 1) * stride), row * (stride + 1) + 1);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8); // bit depth 8, colour type RGBA, deflate, no filter, no interlace
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, crc]);
}
