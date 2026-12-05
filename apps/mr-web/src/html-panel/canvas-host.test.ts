import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { HtmlCanvasHost, type PaintableTexture } from './canvas-host';

/** A canvas with the paint API that happy-dom lacks. */
function drawableCanvas() {
  const canvas = document.createElement('canvas') as HTMLCanvasElement & {
    requestPaint: () => void;
    onpaint: ((event: { changedElements: readonly Element[] }) => void) | null;
  };
  canvas.requestPaint = vi.fn();
  canvas.onpaint = null;
  return canvas;
}

function fakeTexture(element: HTMLElement) {
  return { element, paint: vi.fn<() => void>() } satisfies PaintableTexture;
}

/** WebGL 2 with the element upload, which happy-dom does not have. */
class WebGl2WithUpload {
  texElementSubImage2D() {}
}

beforeEach(() => {
  vi.stubGlobal('WebGL2RenderingContext', WebGl2WithUpload);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test('sets content="drawable" once (no layoutsubtree), one host per canvas', () => {
  const canvas = drawableCanvas();
  const setAttribute = vi.spyOn(canvas, 'setAttribute');
  const host = HtmlCanvasHost.for(canvas);
  expect(HtmlCanvasHost.for(canvas)).toBe(host);
  expect(canvas.getAttribute('content')).toBe('drawable');
  expect(canvas.hasAttribute('layoutsubtree')).toBe(false);
  expect(setAttribute).toHaveBeenCalledTimes(1);
  expect(host.canvas).toBe(canvas);
});

test('adopts roots as direct children of the canvas', () => {
  const canvas = drawableCanvas();
  const host = HtmlCanvasHost.for(canvas);
  const a = document.createElement('div');
  const b = document.createElement('div');
  host.adopt(a);
  host.adopt(b);
  expect([...canvas.children]).toEqual([a, b]);
});

test('paints a texture whose element changed, and not the others', () => {
  const canvas = drawableCanvas();
  const host = HtmlCanvasHost.for(canvas);
  const a = fakeTexture(document.createElement('div'));
  const b = fakeTexture(document.createElement('div'));
  host.register(a);
  host.register(b);
  canvas.onpaint?.({ changedElements: [a.element, b.element] }); // first paint after register
  a.paint.mockClear();
  b.paint.mockClear();

  canvas.onpaint?.({ changedElements: [b.element] });
  expect(a.paint).not.toHaveBeenCalled();
  expect(b.paint).toHaveBeenCalledTimes(1);
});

test('paints a newly registered texture on the next paint even if its element is not listed', () => {
  const canvas = drawableCanvas();
  const host = HtmlCanvasHost.for(canvas);
  const a = fakeTexture(document.createElement('div'));
  host.register(a);
  expect(canvas.requestPaint).toHaveBeenCalled();
  canvas.onpaint?.({ changedElements: [] });
  expect(a.paint).toHaveBeenCalledTimes(1);
  canvas.onpaint?.({ changedElements: [] });
  expect(a.paint).toHaveBeenCalledTimes(1);
});

test('paints a texture when only an ancestor of its element is listed as changed', () => {
  const canvas = drawableCanvas();
  const host = HtmlCanvasHost.for(canvas);
  const root = document.createElement('div');
  const content = document.createElement('div');
  root.append(content);
  host.adopt(root);
  const a = fakeTexture(content);
  host.register(a);
  canvas.onpaint?.({ changedElements: [] }); // first paint after register
  a.paint.mockClear();

  canvas.onpaint?.({ changedElements: [root] });
  expect(a.paint).toHaveBeenCalledTimes(1);
  canvas.onpaint?.({ changedElements: [canvas] }); // the canvas itself does not count
  expect(a.paint).toHaveBeenCalledTimes(1);
});

test('stops painting a texture after it unregisters', () => {
  const canvas = drawableCanvas();
  const host = HtmlCanvasHost.for(canvas);
  const a = fakeTexture(document.createElement('div'));
  const unregister = host.register(a);
  unregister();
  canvas.onpaint?.({ changedElements: [a.element] });
  expect(a.paint).not.toHaveBeenCalled();
});

test('a texture that fails to paint does not stop the others', () => {
  const canvas = drawableCanvas();
  const host = HtmlCanvasHost.for(canvas);
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const a = fakeTexture(document.createElement('div'));
  a.paint.mockImplementation(() => {
    throw new Error('no snapshot');
  });
  const b = fakeTexture(document.createElement('div'));
  host.register(a);
  host.register(b);
  canvas.onpaint?.({ changedElements: [a.element, b.element] });
  expect(b.paint).toHaveBeenCalledTimes(1);
  expect(error).toHaveBeenCalled();
});

test('requestPaint asks the canvas for a paint', () => {
  const canvas = drawableCanvas();
  const host = HtmlCanvasHost.for(canvas);
  host.requestPaint();
  expect(canvas.requestPaint).toHaveBeenCalledTimes(1);
});

test('supported needs requestPaint on the canvas and texElementSubImage2D in WebGL 2', () => {
  expect(HtmlCanvasHost.for(drawableCanvas()).supported).toBe(true);
  expect(HtmlCanvasHost.for(document.createElement('canvas')).supported).toBe(false);

  vi.stubGlobal('WebGL2RenderingContext', class {});
  expect(HtmlCanvasHost.for(drawableCanvas()).supported).toBe(false);
});

test('supported is false without WebGL 2, and requestPaint then does nothing', () => {
  vi.stubGlobal('WebGL2RenderingContext', undefined);
  const plain = document.createElement('canvas');
  const host = HtmlCanvasHost.for(plain);
  expect(host.supported).toBe(false);
  expect(() => host.requestPaint()).not.toThrow();
});
