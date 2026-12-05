import {
  FrontSide,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  type WebGLRenderer,
} from 'three';
import type { HtmlCanvasHost } from './canvas-host';
import { ElementTexture } from './element-texture';
import { Retargeter } from './retarget';

export interface HtmlPanelOptions {
  /** The plane's width in metres; its height follows the content's aspect. */
  widthM: number;
  /** Classes for the content element, which sets the panel's CSS width and look. */
  className?: string;
}

/**
 * One HTML panel in the scene: an element drawn onto a plane, which also takes the browser's
 * XR input. Render into `content` (for example with `renderInto`) and add `object` to the
 * scene.
 *
 * Structure (ADR 0027): `root` is a direct child of the renderer's canvas. It carries the
 * transform XR input routing reads, and receives the routed events. `content` is the nested
 * drawable inside it, the element that is drawn; its top-left corner is the root's.
 */
export class HtmlPanel {
  /** The canvas's direct child: carries the XR transform and receives the browser's input. */
  readonly root: HTMLElement;
  /** The drawn element. Put the panel's DOM in here. */
  readonly content: HTMLElement;
  /** The plane, `widthM` wide; its height is 0 until the content is first drawn. */
  readonly object: Mesh<PlaneGeometry, MeshBasicMaterial>;

  private readonly widthM: number;
  private readonly texture: ElementTexture;
  private readonly retargeter: Retargeter;
  /** The content's CSS width when it was last drawn; 0 before. */
  private cssWidth = 0;
  private readonly pxToPlane = new Matrix4();
  private readonly cssMatrix = new Matrix4();
  private transform = '';
  private readonly onResize = () => this.fit();

  constructor(host: HtmlCanvasHost, renderer: WebGLRenderer, options: HtmlPanelOptions) {
    this.widthM = options.widthM;
    this.root = document.createElement('div');
    // Every root sits at the canvas's top-left corner, so its layout adds no offset to the XR
    // transform and its local point is the content's (siblings would otherwise stack).
    Object.assign(this.root.style, {
      position: 'absolute',
      left: '0',
      top: '0',
      margin: '0',
      padding: '0',
      border: '0',
      transformOrigin: '0 0',
      pointerEvents: 'none',
    });
    this.content = document.createElement('div');
    this.content.setAttribute('drawable', '');
    this.content.setAttribute('data-html-panel-content', '');
    if (options.className !== undefined) this.content.className = options.className;
    this.root.append(this.content);
    // Adopted and drawable before the texture registers, so its first paint can draw it.
    host.adopt(this.root);

    this.texture = new ElementTexture(host, this.content, renderer);
    this.texture.addEventListener('resize', this.onResize);
    this.object = new Mesh(
      new PlaneGeometry(this.widthM, 0),
      new MeshBasicMaterial({
        map: this.texture,
        transparent: true,
        side: FrontSide,
        // UI colours match the CSS, as UIKit panels do.
        toneMapped: false,
      }),
    );
    this.retargeter = new Retargeter(this.root, this.content);
  }

  /**
   * Places the root where the plane is, for XR input routing: `localFromWorld` is the
   * session's `local ← world` (`LocalSpace`). `null` (outside XR) removes the transform, as
   * does a panel not drawn yet.
   */
  syncXr(localFromWorld: Matrix4 | null): void {
    let transform = '';
    if (localFromWorld !== null && this.cssWidth > 0) {
      this.object.updateWorldMatrix(true, false);
      this.cssMatrix
        .multiplyMatrices(localFromWorld, this.object.matrixWorld)
        .multiply(this.pxToPlane);
      // Both are column-major.
      transform = `matrix3d(${this.cssMatrix.elements.join(',')})`;
    }
    if (transform === this.transform) return;
    this.transform = transform;
    this.root.style.transform = transform;
  }

  /** Whether the panel takes input: `pointer-events` on the root. Panels start without. */
  setInteractive(on: boolean): void {
    this.root.style.pointerEvents = on ? 'auto' : 'none';
  }

  /** Removes the panel's elements and plane and frees its GPU resources. */
  dispose(): void {
    this.retargeter.dispose();
    this.texture.removeEventListener('resize', this.onResize);
    this.texture.dispose();
    this.object.removeFromParent();
    this.object.geometry.dispose();
    this.object.material.dispose();
    this.root.remove();
  }

  /** Fits the plane to the drawn image and the px → plane mapping to the content's width. */
  private fit(): void {
    const { width, height } = this.texture.size;
    const heightM = (this.widthM * height) / width;
    this.object.geometry.dispose();
    this.object.geometry = new PlaneGeometry(this.widthM, heightM);

    this.cssWidth = this.content.offsetWidth;
    // CSS px (x right, y down, origin at the content's top-left) → the plane's local metres
    // (centred, y up, +z its front). z keeps its scale (1), as on the headset spike.
    const s = this.widthM / this.cssWidth;
    this.pxToPlane.set(s, 0, 0, -this.widthM / 2, 0, -s, 0, heightM / 2, 0, 0, 1, 0, 0, 0, 0, 1);
  }
}
