import type { WebGLRenderer } from 'three';
import { expect, test, vi } from 'vite-plus/test';
import { HtmlCanvasHost } from './canvas-host';
import { ElementTexture } from './element-texture';
import { HtmlContent } from './html-content';

/** A renderer with just what ElementTexture uses: it "allocates" and "uploads" nothing. */
function fakeRenderer() {
  const properties = new WeakMap<object, Record<string, unknown>>();
  const get = (o: object) => {
    let p = properties.get(o);
    if (p === undefined) properties.set(o, (p = {}));
    return p;
  };
  const gl = { bindTexture() {}, pixelStorei() {}, texElementSubImage2D() {} };
  return {
    getContext: () => gl,
    properties: { get },
    initTexture: (texture: object) => void (get(texture).__webglTexture = {}),
    resetState() {},
  } as unknown as WebGLRenderer;
}

/**
 * Content on a canvas whose drawn image of it is `image` device px (in an immersive session
 * the canvas's pixel scale can differ between x and y) and whose CSS layout is `layout`.
 */
function setup(
  layout = { width: 600, height: 400, scrollHeight: 900 },
  image = { width: 1600, height: 300 },
) {
  const canvas = document.createElement('canvas') as HTMLCanvasElement & Record<string, unknown>;
  canvas.requestPaint = vi.fn();
  canvas.getElementImageDefaultSize = () => ({ ...image });
  const content = new HtmlContent(HtmlCanvasHost.for(canvas), fakeRenderer(), {
    className: 'p-4',
  });
  Object.defineProperty(content.element, 'offsetWidth', { get: () => layout.width });
  Object.defineProperty(content.element, 'offsetHeight', { get: () => layout.height });
  Object.defineProperty(content.element, 'scrollHeight', { get: () => layout.scrollHeight });
  return { canvas, content };
}

test('a drawable element inside a root adopted by the canvas, taking no input', () => {
  const { canvas, content } = setup();
  const root = content.element.parentElement!;
  expect(root.parentElement).toBe(canvas);
  expect(content.element.hasAttribute('drawable')).toBe(true);
  expect(content.element.hasAttribute('data-html-panel-content')).toBe(true);
  expect(content.element.className).toBe('p-4');
  expect(root.style.pointerEvents).toBe('none');
  expect(root.style.transform).toBe('');
  expect(content.texture).toBeInstanceOf(ElementTexture);
  expect(content.texture.element).toBe(content.element);
});

test('the canvas no longer opts into XR input routing', () => {
  const { canvas } = setup();
  expect(canvas.hasAttribute('layoutsubtree')).toBe(false);
});

test('setSize sets the CSS size of the visible part', () => {
  const { content } = setup();
  content.setSize(600, 400);
  expect(content.element.style.width).toBe('600px');
  expect(content.element.style.height).toBe('400px');
  expect(content.element.style.overflow).toBe('hidden');
});

test('the size is the CSS layout, never the drawn image’s pixel aspect', () => {
  const { content } = setup();
  expect(content.layoutSize()).toEqual({ width: 600, height: 400 });
});

test('the content height is all of the text, also the part not shown', () => {
  const { content } = setup();
  expect(content.contentHeight()).toBe(900);
});

test('scrollTo scrolls the element itself, so only the visible part is drawn', () => {
  const { content } = setup();
  content.scrollTo(250);
  expect(content.element.scrollTop).toBe(250);
});

test('dispose removes the elements', () => {
  const { canvas, content } = setup();
  content.dispose();
  expect(canvas.children).toHaveLength(0);
});
