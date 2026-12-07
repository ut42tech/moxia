import { CanvasTexture, Sprite, SpriteMaterial } from '@iwsdk/core';
import { canvasFont, onFontsLoaded, whenFontReady } from './canvas-font';

const WIDTH = 1024;
const HEIGHT = 256;
const PADDING = 28;
const NAME_PX = 34;
const TEXT_PX = 46;
const MAX_LINES = 3;

/** Splits text into lines that fit `width`; Japanese has no spaces, so it wraps per character. */
function wrap(g: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const ch of text) {
    if (g.measureText(line + ch).width > width && line !== '') {
      lines.push(line);
      line = '';
    }
    line += ch;
  }
  if (line !== '') lines.push(line);
  if (lines.length <= MAX_LINES) return lines;
  // Keep the end of a long utterance: the newest words matter most.
  const kept = lines.slice(-MAX_LINES);
  kept[0] = `…${kept[0]?.slice(1) ?? ''}`;
  return kept;
}

/**
 * A caption drawn on a canvas (spec 0005): the speaker's name and what they say. A sprite
 * always faces the viewer. Canvas text is LINE Seed JP, so Japanese shows, which the
 * panel's UIKit font cannot; it is drawn again when the font has loaded.
 */
export class CaptionSprite {
  readonly sprite: Sprite;
  private readonly canvas = document.createElement('canvas');
  private readonly texture: CanvasTexture;
  private shown = '';
  private disposed = false;
  private readonly stopFontWatch: () => void;
  private current: { name: string; text: string; final: boolean } | null = null;

  /** `widthMetres` is the sprite's width in the scene. */
  constructor(widthMetres: number) {
    this.canvas.width = WIDTH;
    this.canvas.height = HEIGHT;
    this.texture = new CanvasTexture(this.canvas);
    this.sprite = new Sprite(
      new SpriteMaterial({ map: this.texture, depthTest: false, transparent: true }),
    );
    this.sprite.scale.set(widthMetres, (widthMetres * HEIGHT) / WIDTH, 1);
    this.sprite.renderOrder = 10;
    this.sprite.visible = false;
    // A caption is never pressed. Pointers that reach it must skip it: three's
    // Sprite.raycast needs `raycaster.camera`, which the pointers do not set, and the
    // exception it throws inside a frame stops the render loop.
    this.sprite.pointerEvents = 'none';
    // Canvas text does not wait for the font: draw again once it has loaded.
    this.stopFontWatch = onFontsLoaded(() => this.draw());
  }

  /** Shows a caption, or hides the sprite for null. Redraws only when something changed. */
  set(caption: { name: string; text: string; final: boolean } | null): void {
    const key = caption === null ? '' : `${caption.name}\n${caption.text}\n${caption.final}`;
    if (key === this.shown) return;
    this.shown = key;
    this.current = caption;
    this.sprite.visible = caption !== null;
    if (caption === null) return;
    this.draw();
    // Starts the download. `loadingdone` draws again when it finishes; an already loaded
    // font fires no event, so the promise draws too (unless the caption moved on).
    const redraw = (): void => {
      if (this.shown === key) this.draw();
    };
    void whenFontReady(canvasFont(700, NAME_PX), caption.name).then(redraw);
    void whenFontReady(canvasFont(caption.final ? 700 : 400, TEXT_PX), caption.text).then(redraw);
  }

  /** Stops watching fonts and frees the texture; the sprite is not used afterwards. */
  dispose(): void {
    this.disposed = true;
    this.stopFontWatch();
    this.texture.dispose();
  }

  private draw(): void {
    const caption = this.current;
    if (this.disposed || caption === null) return;
    const g = this.canvas.getContext('2d');
    if (g === null) return;
    g.clearRect(0, 0, WIDTH, HEIGHT);
    g.fillStyle = caption.final ? 'rgba(0,0,0,0.78)' : 'rgba(0,0,0,0.55)';
    g.beginPath();
    g.roundRect(0, 0, WIDTH, HEIGHT, 32);
    g.fill();
    g.textBaseline = 'top';
    g.fillStyle = '#f5d90a';
    g.font = canvasFont(700, NAME_PX);
    g.fillText(caption.name, PADDING, PADDING, WIDTH - PADDING * 2);
    g.fillStyle = caption.final ? '#ffffff' : '#c9cbd1';
    g.font = canvasFont(caption.final ? 700 : 400, TEXT_PX);
    const lines = wrap(g, caption.text, WIDTH - PADDING * 2);
    lines.forEach((line, i) =>
      g.fillText(line, PADDING, PADDING + NAME_PX + 14 + i * (TEXT_PX + 8)),
    );
    this.texture.needsUpdate = true;
  }
}
