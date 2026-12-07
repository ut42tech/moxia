/** The family `@moxia/ui` loads; only these two weights exist. */
const FAMILY = '"LINE Seed JP", sans-serif';

/** A canvas `font` string: LINE Seed JP, with `sans-serif` until the web font arrives. */
export function canvasFont(weight: 400 | 700, px: number): string {
  return `${weight} ${px}px ${FAMILY}`;
}

/**
 * Canvas text does not wait for web fonts. Resolves once `font` is loaded for `text` (the
 * text selects which unicode-range slices download); a failed load resolves too, so the
 * caller draws with the fallback.
 */
export async function whenFontReady(font: string, text: string): Promise<void> {
  try {
    await document.fonts.load(font, text);
  } catch {
    // Draw with the fallback font.
  }
}

/** Calls `listener` whenever a font finishes loading; returns the way to stop. */
export function onFontsLoaded(listener: () => void): () => void {
  document.fonts.addEventListener('loadingdone', listener);
  return () => document.fonts.removeEventListener('loadingdone', listener);
}
