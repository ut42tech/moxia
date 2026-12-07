import { LinearFilter, SRGBColorSpace, type WebGLRenderer } from 'three';
import { afterEach, expect, test, vi } from 'vite-plus/test';
import { HtmlCanvasHost } from './canvas-host';
import { ElementTexture } from './element-texture';

const TEXTURE_2D = 0x0de1;
const UNPACK_FLIP_Y_WEBGL = 0x9240;
const UNPACK_PREMULTIPLY_ALPHA_WEBGL = 0x9241;
const UNPACK_COLORSPACE_CONVERSION_WEBGL = 0x9243;
const NONE = 0;

/** A WebGL 2 context with only what ElementTexture calls, recording the calls. */
function fakeGl() {
  return {
    TEXTURE_2D,
    UNPACK_FLIP_Y_WEBGL,
    UNPACK_PREMULTIPLY_ALPHA_WEBGL,
    UNPACK_COLORSPACE_CONVERSION_WEBGL,
    NONE,
    bindTexture: vi.fn(),
    pixelStorei: vi.fn(),
    texElementSubImage2D: vi.fn(
      (
        _target: number,
        _level: number,
        _x: number,
        _y: number,
        _element: Element,
        _size: { width: number; height: number },
      ) => {},
    ),
  };
}

/** A renderer whose initTexture "allocates" a GL texture of the texture's image size. */
function fakeRenderer(gl = fakeGl(), maxTextureSize = 16384) {
  const properties = new WeakMap<object, Record<string, unknown>>();
  const get = (o: object) => {
    let p = properties.get(o);
    if (p === undefined) properties.set(o, (p = {}));
    return p;
  };
  const allocations: { width: number; height: number }[] = [];
  const renderer = {
    getContext: () => gl,
    properties: { get },
    initTexture: vi.fn((texture: { image: { width: number; height: number } }) => {
      allocations.push({ width: texture.image.width, height: texture.image.height });
      get(texture).__webglTexture = { allocation: allocations.length };
    }),
    resetState: vi.fn(),
    capabilities: { maxTextureSize },
  };
  return { renderer, gl, allocations, asRenderer: renderer as unknown as WebGLRenderer };
}

/** A host on a canvas with the paint API and a controllable snapshot size. */
function hostWithSnapshot(size: { width: number; height: number }) {
  const canvas = document.createElement('canvas') as HTMLCanvasElement & Record<string, unknown>;
  canvas.requestPaint = vi.fn();
  canvas.getElementImageDefaultSize = vi.fn(() => ({ ...size }));
  return { host: HtmlCanvasHost.for(canvas), size };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

test('is set up as an sRGB, linear, non-mipmapped, flipped texture', () => {
  const { host } = hostWithSnapshot({ width: 10, height: 10 });
  const texture = new ElementTexture(
    host,
    document.createElement('div'),
    fakeRenderer().asRenderer,
  );
  expect(texture.generateMipmaps).toBe(false);
  expect(texture.minFilter).toBe(LinearFilter);
  expect(texture.magFilter).toBe(LinearFilter);
  expect(texture.colorSpace).toBe(SRGBColorSpace);
  expect(texture.flipY).toBe(true);
  expect(texture.size).toEqual({ width: 0, height: 0 });
});

test('allocates on the first paint and on a size change only, and uploads every paint', () => {
  const { host, size } = hostWithSnapshot({ width: 640.4, height: 300 });
  const { renderer, gl, allocations, asRenderer } = fakeRenderer();
  const element = document.createElement('div');
  const texture = new ElementTexture(host, element, asRenderer);

  texture.paint();
  texture.paint();
  expect(allocations).toEqual([{ width: 641, height: 300 }]);
  expect(texture.size).toEqual({ width: 641, height: 300 });

  size.height = 420;
  texture.paint();
  expect(allocations).toEqual([
    { width: 641, height: 300 },
    { width: 641, height: 420 },
  ]);

  expect(gl.texElementSubImage2D.mock.calls).toEqual([
    [TEXTURE_2D, 0, 0, 0, element, { width: 641, height: 300 }],
    [TEXTURE_2D, 0, 0, 0, element, { width: 641, height: 300 }],
    [TEXTURE_2D, 0, 0, 0, element, { width: 641, height: 420 }],
  ]);
  // Each upload goes into the GL texture three allocated last, flipped, then three's state is reset.
  expect(gl.bindTexture).toHaveBeenLastCalledWith(TEXTURE_2D, { allocation: 2 });
  expect(gl.pixelStorei).toHaveBeenCalledWith(UNPACK_FLIP_Y_WEBGL, true);
  // The other unpack flags are set too, not left to whichever texture three uploaded last.
  expect(gl.pixelStorei).toHaveBeenCalledWith(UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  expect(gl.pixelStorei).toHaveBeenCalledWith(UNPACK_COLORSPACE_CONVERSION_WEBGL, NONE);
  expect(renderer.resetState).toHaveBeenCalledTimes(3);
});

test('emits resize with the new size only when the size changed', () => {
  const { host, size } = hostWithSnapshot({ width: 200, height: 100 });
  const texture = new ElementTexture(
    host,
    document.createElement('div'),
    fakeRenderer().asRenderer,
  );
  const resized = vi.fn();
  texture.addEventListener('resize', (event) =>
    resized({ width: event.width, height: event.height }),
  );

  texture.paint();
  texture.paint();
  size.width = 300;
  texture.paint();
  expect(resized.mock.calls).toEqual([
    [{ width: 200, height: 100 }],
    [{ width: 300, height: 100 }],
  ]);
});

test('without getElementImageDefaultSize, uses the layout size in device pixels', () => {
  vi.stubGlobal('devicePixelRatio', 1.5);
  const canvas = document.createElement('canvas') as HTMLCanvasElement & Record<string, unknown>;
  canvas.requestPaint = vi.fn();
  const element = document.createElement('div');
  Object.defineProperty(element, 'offsetWidth', { value: 101 });
  Object.defineProperty(element, 'offsetHeight', { value: 50 });
  const { gl, asRenderer } = fakeRenderer();
  const texture = new ElementTexture(HtmlCanvasHost.for(canvas), element, asRenderer);
  texture.paint();
  expect(texture.size).toEqual({ width: 152, height: 75 });
  expect(gl.texElementSubImage2D).toHaveBeenCalledWith(TEXTURE_2D, 0, 0, 0, element, {
    width: 152,
    height: 75,
  });
});

test('does nothing while the element has no size, and allocates once it has one', () => {
  const { host, size } = hostWithSnapshot({ width: 0, height: 0 });
  const { gl, allocations, asRenderer } = fakeRenderer();
  const texture = new ElementTexture(host, document.createElement('div'), asRenderer);
  texture.paint();
  expect(allocations).toEqual([]);
  expect(gl.texElementSubImage2D).not.toHaveBeenCalled();

  size.width = 10;
  size.height = 20;
  texture.paint();
  expect(allocations).toEqual([{ width: 10, height: 20 }]);
});

test('resets three’s GL state even when the upload throws', () => {
  const { host } = hostWithSnapshot({ width: 10, height: 10 });
  const { renderer, gl, asRenderer } = fakeRenderer();
  gl.texElementSubImage2D.mockImplementation(() => {
    throw new Error('no snapshot');
  });
  const texture = new ElementTexture(host, document.createElement('div'), asRenderer);
  expect(() => texture.paint()).toThrow('no snapshot');
  expect(renderer.resetState).toHaveBeenCalledTimes(1);
});

test('registers with the host, which paints it, and dispose unregisters it', () => {
  const canvas = document.createElement('canvas') as HTMLCanvasElement & Record<string, unknown>;
  canvas.requestPaint = vi.fn();
  canvas.getElementImageDefaultSize = () => ({ width: 4, height: 4 });
  const host = HtmlCanvasHost.for(canvas);
  const element = document.createElement('div');
  const { gl, asRenderer } = fakeRenderer();
  const texture = new ElementTexture(host, element, asRenderer);
  const onpaint = canvas.onpaint as (event: { changedElements: Element[] }) => void;

  onpaint({ changedElements: [element] });
  expect(gl.texElementSubImage2D).toHaveBeenCalledTimes(1);

  texture.dispose();
  onpaint({ changedElements: [element] });
  expect(gl.texElementSubImage2D).toHaveBeenCalledTimes(1);
});

test('a resize keeps the texture registered with the host', () => {
  const canvas = document.createElement('canvas') as HTMLCanvasElement & Record<string, unknown>;
  canvas.requestPaint = vi.fn();
  const size = { width: 4, height: 4 };
  canvas.getElementImageDefaultSize = () => ({ ...size });
  const host = HtmlCanvasHost.for(canvas);
  const element = document.createElement('div');
  const { gl, asRenderer } = fakeRenderer();
  new ElementTexture(host, element, asRenderer);
  const onpaint = canvas.onpaint as (event: { changedElements: Element[] }) => void;

  onpaint({ changedElements: [element] });
  size.width = 8;
  onpaint({ changedElements: [element] });
  onpaint({ changedElements: [element] });
  expect(gl.texElementSubImage2D).toHaveBeenCalledTimes(3);
});

test('an image taller than the GPU can hold is not uploaded; the element is capped to fit', () => {
  // In an immersive session the canvas's pixel scale grows: 500 CSS px draw as 2000 px.
  const { host } = hostWithSnapshot({ width: 600, height: 2000 });
  const { gl, allocations, asRenderer } = fakeRenderer(fakeGl(), 1000);
  const element = document.createElement('div');
  Object.defineProperty(element, 'offsetHeight', { get: () => 500 });
  const texture = new ElementTexture(host, element, asRenderer);
  texture.paint();
  expect(allocations).toEqual([]);
  expect(gl.texElementSubImage2D).not.toHaveBeenCalled();
  // 1000 device px at 4 device px per CSS px.
  expect(element.style.maxHeight).toBe('250px');
});

test('with beforeFirstPaint, the first upload waits for it and then repaints', async () => {
  const { host } = hostWithSnapshot({ width: 100, height: 50 });
  const { gl, asRenderer } = fakeRenderer();
  const element = document.createElement('div');
  element.textContent = 'こんにちは';
  let resolve!: () => void;
  const gate = vi.fn(() => new Promise<void>((r) => (resolve = r)));
  const texture = new ElementTexture(host, element, asRenderer, gate);
  const repaint = vi.spyOn(host, 'repaint');

  texture.paint();
  texture.paint();
  expect(gate).toHaveBeenCalledTimes(1);
  expect(gate).toHaveBeenCalledWith('こんにちは');
  expect(gl.texElementSubImage2D).not.toHaveBeenCalled();

  resolve();
  await Promise.resolve();
  await Promise.resolve();
  expect(repaint).toHaveBeenCalledWith(texture);
  texture.paint();
  expect(gl.texElementSubImage2D).toHaveBeenCalledTimes(1);
});

test('a failed beforeFirstPaint still lets the first upload happen', async () => {
  const { host } = hostWithSnapshot({ width: 100, height: 50 });
  const { gl, asRenderer } = fakeRenderer();
  const texture = new ElementTexture(host, document.createElement('div'), asRenderer, () =>
    Promise.reject(new Error('no font')),
  );
  texture.paint();
  await Promise.resolve();
  await Promise.resolve();
  texture.paint();
  expect(gl.texElementSubImage2D).toHaveBeenCalledTimes(1);
});
