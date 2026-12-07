import { afterEach, expect, test, vi } from 'vite-plus/test';
import { CaptionSprite } from './caption-sprite';
import { canvasFont, onFontsLoaded, whenFontReady } from './canvas-font';

/** A stand-in for `document.fonts` that records loads and lets a test fire `loadingdone`. */
function fakeFonts() {
  const target = new EventTarget();
  const load = vi.fn(() => Promise.resolve([] as FontFace[]));
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(target, { load }),
  });
  return { load, done: () => target.dispatchEvent(new Event('loadingdone')) };
}

afterEach(() => {
  Reflect.deleteProperty(document, 'fonts');
  vi.restoreAllMocks();
});

test('canvasFont names LINE Seed JP with a sans-serif fallback', () => {
  expect(canvasFont(700, 32)).toBe('700 32px "LINE Seed JP", sans-serif');
  expect(canvasFont(400, 46)).toBe('400 46px "LINE Seed JP", sans-serif');
});

test('whenFontReady loads the font for the text it will draw', async () => {
  const fonts = fakeFonts();
  await whenFontReady('700 32px "LINE Seed JP", sans-serif', 'こんにちは');
  expect(fonts.load).toHaveBeenCalledWith('700 32px "LINE Seed JP", sans-serif', 'こんにちは');
});

test('onFontsLoaded calls back on loadingdone until unsubscribed', () => {
  const fonts = fakeFonts();
  const listener = vi.fn();
  const off = onFontsLoaded(listener);
  fonts.done();
  expect(listener).toHaveBeenCalledTimes(1);
  off();
  fonts.done();
  expect(listener).toHaveBeenCalledTimes(1);
});

test('a caption drawn before the font loads is drawn again when it has loaded', () => {
  const fonts = fakeFonts();
  const used: string[] = [];
  const g = {
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    roundRect: vi.fn(),
    fill: vi.fn(),
    measureText: (t: string) => ({ width: t.length * 10 }),
    fillText: vi.fn(() => used.push(g.font)),
    font: '',
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    g as unknown as CanvasRenderingContext2D,
  );
  const caption = new CaptionSprite(1);
  caption.set({ name: 'Aki', text: 'こんにちは', final: true });
  expect(fonts.load).toHaveBeenCalledWith(canvasFont(700, 46), 'こんにちは');
  expect(g.fillText).toHaveBeenCalledTimes(2);
  expect(used).toEqual([canvasFont(700, 34), canvasFont(700, 46)]);
  fonts.done();
  expect(g.fillText).toHaveBeenCalledTimes(4);
});

function stubContext() {
  const g = {
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    roundRect: vi.fn(),
    fill: vi.fn(),
    measureText: (t: string) => ({ width: t.length * 10 }),
    fillText: vi.fn(),
    font: '',
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    g as unknown as CanvasRenderingContext2D,
  );
  return g;
}

test('a disposed caption stops redrawing on loadingdone and frees its texture', () => {
  const fonts = fakeFonts();
  const g = stubContext();
  const caption = new CaptionSprite(1);
  caption.set({ name: 'Aki', text: 'hi', final: true });
  const texture = (caption.sprite.material as { map: { dispose(): void } }).map;
  const disposeTexture = vi.spyOn(texture, 'dispose');
  caption.dispose();
  expect(disposeTexture).toHaveBeenCalledTimes(1);
  g.fillText.mockClear();
  fonts.done();
  expect(g.fillText).not.toHaveBeenCalled();
});

test('a caption set while the font is already loaded is drawn again once the load resolves', async () => {
  fakeFonts();
  const g = stubContext();
  const caption = new CaptionSprite(1);
  caption.set({ name: 'Aki', text: 'hi', final: false });
  expect(g.fillText).toHaveBeenCalledTimes(2);
  await Promise.resolve();
  await Promise.resolve();
  expect(g.fillText.mock.calls.length).toBeGreaterThan(2);
});

test('whenFontReady gives up on a load that never settles after FONT_WAIT_MS', async () => {
  vi.useFakeTimers();
  const fonts = fakeFonts();
  fonts.load.mockImplementation(() => new Promise<FontFace[]>(() => {}));
  const ready = vi.fn();
  void whenFontReady('400 16px "LINE Seed JP"', 'a').then(ready);
  await vi.advanceTimersByTimeAsync(FONT_WAIT_MS - 1);
  expect(ready).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(ready).toHaveBeenCalled();
  vi.useRealTimers();
});
