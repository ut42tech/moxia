/**
 * The parts of HTML-in-Canvas this module uses. TypeScript's DOM types do not have them yet;
 * they are kept local (not added to the global types) so they cannot clash once they do.
 */
export interface DrawableCanvas extends HTMLCanvasElement {
  /** Asks the browser for a paint event, in which drawable children can be uploaded. */
  requestPaint(): void;
  /** The paint event: which drawable children changed since the last paint. */
  onpaint: ((event: PaintEvent) => void) | null;
  /** The size, in device pixels, of an element's drawn image. Not in every browser yet. */
  getElementImageDefaultSize?(element: Element): { width: number; height: number };
}

/** The canvas's paint event. */
export interface PaintEvent {
  readonly changedElements: Iterable<Element>;
}

/** What the host paints: a texture made from one element. */
export interface PaintableTexture {
  /** The element whose image the texture holds. */
  readonly element: Element;
  /** Uploads the element's current image. Called inside the canvas's paint event. */
  paint(): void;
}

const hosts = new WeakMap<HTMLCanvasElement, HtmlCanvasHost>();

/**
 * Prepares the renderer's canvas for HTML drawn into the scene, and owns its paint event.
 * There is one per canvas (`HtmlCanvasHost.for`), because a canvas has one `onpaint`:
 * every element texture on it is painted from here, when its element changed.
 */
export class HtmlCanvasHost {
  /** The host of `canvas`, created on first use. */
  static for(canvas: HTMLCanvasElement): HtmlCanvasHost {
    let host = hosts.get(canvas);
    if (host === undefined) {
      host = new HtmlCanvasHost(canvas as DrawableCanvas);
      hosts.set(canvas, host);
    }
    return host;
  }

  /** Whether this browser can draw HTML into the canvas and upload it to WebGL 2. */
  readonly supported: boolean;
  private readonly textures = new Set<PaintableTexture>();
  /** Registered since the last paint: painted once whether or not the browser lists them. */
  private readonly fresh = new Set<PaintableTexture>();

  private constructor(readonly canvas: DrawableCanvas) {
    this.supported =
      'requestPaint' in canvas &&
      typeof WebGL2RenderingContext !== 'undefined' &&
      'texElementSubImage2D' in WebGL2RenderingContext.prototype;
    // `content="drawable"` is the opt-in. Panels take no input (ADR 0030), so the older
    // `layoutsubtree`, which only Quest Browser's XR input routing read, is not set.
    canvas.setAttribute('content', 'drawable');
    canvas.onpaint = (event) => this.paint(event);
  }

  /** Makes `root` a direct child of the canvas, where its drawable content can be drawn. */
  adopt(root: HTMLElement): void {
    this.canvas.append(root);
  }

  /** Paints `texture` from now on (first on the next paint); returns a function that stops. */
  register(texture: PaintableTexture): () => void {
    this.textures.add(texture);
    this.fresh.add(texture);
    this.requestPaint();
    return () => {
      this.textures.delete(texture);
      this.fresh.delete(texture);
    };
  }

  /** Paints `texture` on the next paint event even if its element did not change. */
  repaint(texture: PaintableTexture): void {
    if (!this.textures.has(texture)) return;
    this.fresh.add(texture);
    this.requestPaint();
  }

  /** Asks for a paint event, for example after a texture's element changed. */
  requestPaint(): void {
    if (this.supported) this.canvas.requestPaint();
  }

  private paint(event: PaintEvent): void {
    const changed = new Set(event.changedElements);
    for (const texture of this.textures) {
      if (!this.fresh.has(texture) && !this.changed(texture.element, changed)) continue;
      this.fresh.delete(texture);
      // One panel that cannot be drawn must not keep the others from updating.
      try {
        texture.paint();
      } catch (error) {
        console.error('html panel: paint failed', error);
      }
    }
  }

  /**
   * Whether `element` or one of its ancestors below the canvas changed. The browser may list
   * the canvas's direct child (a panel root) rather than the nested element a texture draws.
   */
  private changed(element: Element, changed: ReadonlySet<Element>): boolean {
    for (let e: Element | null = element; e !== null && e !== this.canvas; e = e.parentElement) {
      if (changed.has(e)) return true;
    }
    return false;
  }
}
