import type { WebGLRenderer } from 'three';
import type { HtmlCanvasHost } from './canvas-host';
import { ElementTexture } from './element-texture';

export interface HtmlContentOptions {
  /** Classes for the drawn element: its look. Its size is set with `setSize`. */
  className?: string;
  /**
   * Awaited, with the element's text, before the texture's first upload (for example to load
   * the fonts the text needs). A rejection counts as done.
   */
  beforeFirstPaint?: (text: string) => Promise<void>;
}

/**
 * HTML drawn into the scene, for display only (ADR 0030): an element laid out by the browser
 * at a given CSS size, and the texture that holds its drawn image. Text taller than the
 * element is scrolled by code (`scrollTo`), so only the visible part is drawn: UIKit shows the
 * texture as is and never clips it. (three's clipping planes are wrong in one eye when IWSDK
 * renders both eyes in one pass, which puts the clipped edges at the wrong depth.)
 *
 * Structure (ADR 0027): `element` is a nested drawable inside a root that is a direct child
 * of the renderer's canvas (an element's own transform would be part of its image).
 */
export class HtmlContent {
  /** The drawn element. Put the content's DOM in here. */
  readonly element: HTMLElement;
  /** The element's drawn image. */
  readonly texture: ElementTexture;
  private readonly root: HTMLElement;

  constructor(host: HtmlCanvasHost, renderer: WebGLRenderer, options: HtmlContentOptions = {}) {
    this.root = document.createElement('div');
    Object.assign(this.root.style, {
      position: 'absolute',
      left: '0',
      top: '0',
      margin: '0',
      padding: '0',
      border: '0',
      pointerEvents: 'none',
    });
    this.element = document.createElement('div');
    this.element.setAttribute('drawable', '');
    this.element.setAttribute('data-html-panel-content', '');
    if (options.className !== undefined) this.element.className = options.className;
    this.element.style.overflow = 'hidden';
    this.root.append(this.element);
    // Adopted and drawable before the texture registers, so its first paint can draw it.
    host.adopt(this.root);
    this.texture = new ElementTexture(host, this.element, renderer, options.beforeFirstPaint);
  }

  /** Lays the visible part out `width` × `height` CSS px; the browser reflows and repaints it. */
  setSize(width: number, height: number): void {
    this.element.style.width = `${width}px`;
    this.element.style.height = `${height}px`;
  }

  /**
   * The visible part's size in CSS px, from layout. Never from the drawn image: in an
   * immersive session the canvas's pixel scale can differ between x and y.
   */
  layoutSize(): { width: number; height: number } {
    return { width: this.element.offsetWidth, height: this.element.offsetHeight };
  }

  /**
   * The height of all of the content in CSS px, also what is scrolled out of view. Cheap
   * enough to read every frame, which is how a window follows reflows (React renders and the
   * browser lays out later).
   */
  contentHeight(): number {
    return this.element.scrollHeight;
  }

  /** Scrolls the content `top` CSS px down; the browser repaints the element. */
  scrollTo(top: number): void {
    this.element.scrollTop = top;
  }

  /** Removes the element and frees its texture. */
  dispose(): void {
    this.texture.dispose();
    this.root.remove();
  }
}
