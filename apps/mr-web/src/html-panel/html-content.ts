import type { WebGLRenderer } from 'three';
import type { HtmlCanvasHost } from './canvas-host';
import { ElementTexture } from './element-texture';

/** The tallest content drawn, in CSS px; taller text is cut off (a texture has a limit). */
export const MAX_DRAWN_PX = 4096;

export interface HtmlContentOptions {
  /** Classes for the drawn element: its look. Its width is set with `setWidth`. */
  className?: string;
}

/**
 * HTML drawn into the scene, for display only (ADR 0030): an element laid out by the browser
 * at a given CSS width and its natural height, and the texture that holds its drawn image.
 * UIKit shows the texture and does layout, clipping and input; the element takes no input.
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
    Object.assign(this.element.style, { maxHeight: `${MAX_DRAWN_PX}px`, overflow: 'hidden' });
    this.root.append(this.element);
    // Adopted and drawable before the texture registers, so its first paint can draw it.
    host.adopt(this.root);
    this.texture = new ElementTexture(host, this.element, renderer);
  }

  /** Lays the content out `cssPx` wide; the browser reflows and repaints it. */
  setWidth(cssPx: number): void {
    this.element.style.width = `${cssPx}px`;
  }

  /**
   * The content's size in CSS px, from layout. Never from the drawn image: in an immersive
   * session the canvas's pixel scale can differ between x and y. Cheap enough to read every
   * frame, which is how a window follows reflows (React renders and the browser lays out later).
   */
  layoutSize(): { width: number; height: number } {
    return {
      width: this.element.offsetWidth,
      height: Math.min(this.element.offsetHeight, MAX_DRAWN_PX),
    };
  }

  /** Removes the element and frees its texture. */
  dispose(): void {
    this.texture.dispose();
    this.root.remove();
  }
}
