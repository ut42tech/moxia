import {
  LinearFilter,
  SRGBColorSpace,
  Texture,
  type TextureEventMap,
  type WebGLRenderer,
} from 'three';
import type { HtmlCanvasHost, PaintableTexture } from './canvas-host';

/** A size in device pixels. */
export interface PixelSize {
  width: number;
  height: number;
}

/** The events of an `ElementTexture`: three's, and `resize` when the element's image size changed. */
export interface ElementTextureEventMap extends TextureEventMap {
  resize: PixelSize;
}

/** The WebGL 2 upload call of HTML-in-Canvas, not yet in TypeScript's DOM types. */
interface ElementUpload {
  texElementSubImage2D(
    target: GLenum,
    level: GLint,
    xoffset: GLint,
    yoffset: GLint,
    element: Element,
    size: PixelSize,
  ): void;
}

/**
 * A three texture holding the drawn image of one HTML element: a child (or deeper drawable
 * descendant) of the renderer's canvas. It registers with the canvas's host, which calls
 * `paint` whenever the browser repaints the element.
 *
 * A size change re-creates the GL texture through three's `dispose` event, so a `dispose`
 * event does not mean the texture's end of life; `dispose()` does.
 *
 * three's `HTMLTexture` is not used because it moves its element to be a direct child of the
 * canvas, while panels need a nested drawable (ADR 0027). Replace this class with it once
 * three draws nested drawables.
 */
export class ElementTexture
  extends Texture<PixelSize, ElementTextureEventMap>
  implements PaintableTexture
{
  /** The element's image size in device pixels; 0 × 0 until the first paint. */
  readonly size: PixelSize = { width: 0, height: 0 };
  private readonly unregister: () => void;
  /** The wait for `beforeFirstPaint`: not started, running, or done (or never needed). */
  private gate: 'idle' | 'waiting' | 'open';

  /**
   * `beforeFirstPaint`, when given, is awaited (with the element's text) before the first
   * upload: a drawn image of text is not redrawn by the browser after the upload, so the
   * caller can make sure the fonts it needs are loaded first.
   */
  constructor(
    private readonly host: HtmlCanvasHost,
    readonly element: HTMLElement,
    private readonly renderer: WebGLRenderer,
    private readonly beforeFirstPaint?: (text: string) => Promise<void>,
  ) {
    super();
    this.image = { width: 0, height: 0 };
    // three only allocates the GL storage; the image comes from `paint`.
    this.source.dataReady = false;
    this.generateMipmaps = false;
    this.minFilter = LinearFilter;
    this.magFilter = LinearFilter;
    this.colorSpace = SRGBColorSpace;
    this.flipY = true;
    this.gate = beforeFirstPaint === undefined ? 'open' : 'idle';
    this.unregister = host.register(this);
  }

  /**
   * Uploads the element's current image, first (re)allocating the texture when the image size
   * changed, and then emits `resize`. Runs in the canvas's paint event, never inside a render:
   * it resets three's GL state, which drops the current render target.
   */
  paint(): void {
    const size = this.imageSize();
    if (size.width === 0 || size.height === 0) return; // not laid out yet; nothing to draw
    if (this.gate !== 'open') {
      this.startGate();
      return;
    }
    if (this.capToFit(size)) return; // the browser redraws it smaller
    const resized = size.width !== this.size.width || size.height !== this.size.height;
    if (resized) this.allocate(size);
    // three keeps its GL texture in the renderer's properties under this (internal) name.
    const { __webglTexture: glTexture } = this.renderer.properties.get(this) as {
      __webglTexture?: WebGLTexture;
    };
    if (glTexture === undefined) return; // three deferred the allocation; the next paint retries
    if (resized) Object.assign(this.size, size);

    const gl = this.renderer.getContext() as WebGL2RenderingContext & ElementUpload;
    try {
      gl.bindTexture(gl.TEXTURE_2D, glTexture);
      // Set every unpack flag three sets for its own uploads; otherwise the last texture three
      // uploaded decides them. An sRGB texture is not colour-converted (three uses NONE too).
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, this.flipY);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, this.premultiplyAlpha);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.texElementSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.element, size);
    } finally {
      // The calls above went around three's state cache.
      this.renderer.resetState();
    }
    if (resized) this.dispatchEvent({ type: 'resize', ...size });
  }

  /** Waits for `beforeFirstPaint` once, then asks the host to paint this texture again. */
  private startGate(): void {
    if (this.gate !== 'idle') return;
    this.gate = 'waiting';
    const settle = () => {
      this.gate = 'open';
      this.host.repaint(this);
    };
    this.beforeFirstPaint?.(this.element.textContent ?? '').then(settle, settle);
  }

  /**
   * Whether the image is taller than the GPU's largest texture. Then the element is capped to
   * the CSS height that fits (in an immersive session a CSS pixel can be several device
   * pixels), and nothing is uploaded until it is drawn again.
   */
  private capToFit(size: PixelSize): boolean {
    const max = this.renderer.capabilities.maxTextureSize;
    if (size.width <= max && size.height <= max) return false;
    const cssHeight = this.element.offsetHeight;
    const perCss = cssHeight > 0 ? size.height / cssHeight : 1;
    this.element.style.maxHeight = `${Math.floor(max / perCss)}px`;
    this.element.style.overflow = 'hidden';
    return true;
  }

  /** Stops painting and frees the GL texture. */
  override dispose(): void {
    this.unregister();
    super.dispose();
  }

  /** The element's image size: the browser's when it says, else its layout size. */
  private imageSize(): PixelSize {
    const measured = this.host.canvas.getElementImageDefaultSize?.(this.element) ?? {
      width: this.element.offsetWidth * devicePixelRatio,
      height: this.element.offsetHeight * devicePixelRatio,
    };
    return { width: Math.ceil(measured.width), height: Math.ceil(measured.height) };
  }

  /**
   * Lets three allocate storage of `size`, so its own bookkeeping (memory info, dispose,
   * filters) stays consistent. three allocates immutable storage (`texStorage2D`), which
   * cannot change size, so a new size first frees the old texture (`dispose` event; a no-op
   * before the first allocation) and three then creates a fresh one.
   */
  private allocate(size: PixelSize): void {
    super.dispose();
    this.image = { ...size };
    this.needsUpdate = true;
    this.renderer.initTexture(this);
  }
}
