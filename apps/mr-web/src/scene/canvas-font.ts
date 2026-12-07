/** The family `@moxia/ui` loads; only these two weights exist. */
const FAMILY = '"LINE Seed JP", sans-serif';

/** A canvas `font` string: LINE Seed JP, with `sans-serif` until the web font arrives. */
export function canvasFont(weight: 400 | 700, px: number): string {
  return `${weight} ${px}px ${FAMILY}`;
}

/** How long a caller waits for a font before drawing with the fallback. */
export const FONT_WAIT_MS = 3000;

/**
 * Canvas text does not wait for web fonts. Resolves once `font` is loaded for `text` (the
 * text selects which unicode-range slices download); a failed or stalled load (after
 * `FONT_WAIT_MS`) resolves too, so the caller draws with the fallback.
 */
export async function whenFontReady(font: string, text: string): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, FONT_WAIT_MS);
  });
  try {
    await Promise.race([document.fonts.load(font, text), timeout]);
  } catch {
    // Draw with the fallback font.
  } finally {
    clearTimeout(timer);
  }
}

/** Calls `listener` whenever a font finishes loading; returns the way to stop. */
export function onFontsLoaded(listener: () => void): () => void {
  document.fonts.addEventListener('loadingdone', listener);
  return () => document.fonts.removeEventListener('loadingdone', listener);
}
