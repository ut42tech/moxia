import {
  FrontSide,
  Matrix4,
  MeshBasicMaterial,
  PlaneGeometry,
  Scene,
  type WebGLRenderer,
} from 'three';
import { expect, test, vi } from 'vite-plus/test';
import { HtmlCanvasHost } from './canvas-host';
import { ElementTexture } from './element-texture';
import { HtmlPanel } from './html-panel';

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

/** A panel 0.4 m wide on a canvas whose drawn image of the content is `image` device px. */
function setup(cssWidth = 640) {
  const canvas = document.createElement('canvas') as HTMLCanvasElement & Record<string, unknown>;
  canvas.requestPaint = vi.fn();
  const image = { width: 1280, height: 600 };
  canvas.getElementImageDefaultSize = () => ({ ...image });
  const panel = new HtmlPanel(HtmlCanvasHost.for(canvas), fakeRenderer(), {
    widthM: 0.4,
    className: 'w-[640px] p-4',
  });
  Object.defineProperty(panel.content, 'offsetWidth', { value: cssWidth, configurable: true });
  const paint = () =>
    (canvas.onpaint as (event: { changedElements: Element[] }) => void)({
      changedElements: [panel.content],
    });
  return { canvas, panel, image, paint };
}

function planeSize(panel: HtmlPanel) {
  const { width, height } = (panel.object.geometry as PlaneGeometry).parameters;
  return { width, height };
}

/** The 16 numbers of the root's `matrix3d(…)` transform, column-major as three's. */
function transformOf(panel: HtmlPanel) {
  const match = /^matrix3d\((.*)\)$/.exec(panel.root.style.transform);
  expect(match).not.toBeNull();
  return match![1].split(',').map(Number);
}

test('a drawable content element inside a root adopted by the canvas', () => {
  const { canvas, panel } = setup();
  expect(panel.root.parentElement).toBe(canvas);
  expect(panel.content.parentElement).toBe(panel.root);
  expect(panel.content.hasAttribute('drawable')).toBe(true);
  expect(panel.content.hasAttribute('data-html-panel-content')).toBe(true);
  expect(panel.content.className).toBe('w-[640px] p-4');
  expect(panel.root.hasAttribute('drawable')).toBe(false);
});

test('a transparent, front-sided, untone-mapped plane showing the content’s texture', () => {
  const { panel } = setup();
  const material = panel.object.material as MeshBasicMaterial;
  expect(material).toBeInstanceOf(MeshBasicMaterial);
  expect(material.map).toBeInstanceOf(ElementTexture);
  expect((material.map as ElementTexture).element).toBe(panel.content);
  expect(material.transparent).toBe(true);
  expect(material.side).toBe(FrontSide);
  // UI colours match the CSS, as UIKit panels do.
  expect(material.toneMapped).toBe(false);
});

test('the plane is widthM wide, and its height follows the texture’s resize', () => {
  const { panel, image, paint } = setup();
  expect(planeSize(panel)).toEqual({ width: 0.4, height: 0 }); // nothing drawn yet
  paint();
  expect(planeSize(panel)).toEqual({ width: 0.4, height: 0.1875 });
  const old = panel.object.geometry;
  const disposed = vi.fn();
  old.addEventListener('dispose', disposed);
  image.height = 800;
  paint();
  expect(planeSize(panel)).toEqual({ width: 0.4, height: 0.25 });
  expect(disposed).toHaveBeenCalledTimes(1);
});

test('syncXr(null) clears the transform; before the first paint there is none either', () => {
  const { panel, paint } = setup();
  panel.syncXr(new Matrix4());
  expect(panel.root.style.transform).toBe('');
  paint();
  panel.syncXr(new Matrix4());
  expect(panel.root.style.transform).not.toBe('');
  panel.syncXr(null);
  expect(panel.root.style.transform).toBe('');
  // The next transform is written again, though it equals the one before null.
  panel.syncXr(new Matrix4());
  expect(panel.root.style.transform).not.toBe('');
});

test('syncXr(identity) maps CSS px onto the plane: 0.4 m / 640 px, top-left at (-0.2, h/2, 0)', () => {
  const { panel, paint } = setup();
  paint();
  panel.syncXr(new Matrix4());
  const m = transformOf(panel);
  expect(m[0]).toBeCloseTo(0.000625, 9); // x: one CSS px to the right
  expect(m[5]).toBeCloseTo(-0.000625, 9); // y: CSS y runs down, the plane's y up
  expect(m[10]).toBe(1); // z: the plane's own, unscaled
  expect([m[12], m[13], m[14]]).toEqual([-0.2, 0.09375, 0]); // the content's top-left corner
  expect(panel.root.style.transformOrigin).toMatch(/^0(px)? 0(px)?$/);
});

test('syncXr composes local ← world, the plane’s world matrix, then px → plane', () => {
  const { panel, paint } = setup();
  paint();
  const scene = new Scene();
  scene.position.set(0, 1, 0);
  scene.add(panel.object);
  panel.object.position.set(0, 0.5, -1);
  // `local` is turned 90° about y from world and 1.6 m lower: (x, y, z) → (z, y - 1.6, -x).
  const localFromWorld = new Matrix4().makeRotationY(Math.PI / 2).setPosition(0, -1.6, 0);
  panel.syncXr(localFromWorld);
  const m = transformOf(panel);
  // The CSS x axis, the plane's +x in world, is turned to -z in local.
  expect(m[0]).toBeCloseTo(0, 9);
  expect(m[2]).toBeCloseTo(-0.000625, 9);
  // World matrices are brought up to date first: the top-left corner is
  // (-0.2, 1 + 0.5 + h/2, -1) in world, so (-1, 1.59375 - 1.6, 0.2) in local.
  expect(m[12]).toBeCloseTo(-1, 9);
  expect(m[13]).toBeCloseTo(-0.00625, 9);
  expect(m[14]).toBeCloseTo(0.2, 9);
});

test('syncXr skips the DOM write when the transform did not change', () => {
  const { panel, paint } = setup();
  paint();
  const writes = new MutationObserver(() => {});
  writes.observe(panel.root, { attributes: true, attributeFilter: ['style'] });
  panel.syncXr(new Matrix4());
  expect(writes.takeRecords()).toHaveLength(1);
  panel.syncXr(new Matrix4());
  expect(writes.takeRecords()).toHaveLength(0);
  writes.disconnect();
});

test('setInteractive switches pointer-events on the root; panels start non-interactive', () => {
  const { panel } = setup();
  expect(panel.root.style.pointerEvents).toBe('none');
  panel.setInteractive(true);
  expect(panel.root.style.pointerEvents).toBe('auto');
  panel.setInteractive(false);
  expect(panel.root.style.pointerEvents).toBe('none');
});

test('dispose removes the elements and the plane, and frees texture, geometry and material', () => {
  const { canvas, panel, paint } = setup();
  const scene = new Scene();
  scene.add(panel.object);
  const material = panel.object.material as MeshBasicMaterial;
  const texture = material.map as ElementTexture;
  const freed = { texture: vi.fn(), geometry: vi.fn(), material: vi.fn() };
  texture.addEventListener('dispose', freed.texture);
  panel.object.geometry.addEventListener('dispose', freed.geometry);
  material.addEventListener('dispose', freed.material);
  const draw = vi.spyOn(texture, 'paint');

  panel.dispose();
  expect(canvas.contains(panel.root)).toBe(false);
  expect(panel.object.parent).toBeNull();
  expect(freed.texture).toHaveBeenCalled();
  expect(freed.geometry).toHaveBeenCalled();
  expect(freed.material).toHaveBeenCalled();
  paint();
  expect(draw).not.toHaveBeenCalled(); // unregistered from the host
});
