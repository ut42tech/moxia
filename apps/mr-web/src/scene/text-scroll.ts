const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/**
 * Where the window's text (the summary, the captions) is scrolled to (spec 0010), in CSS
 * pixels from the top.
 * While following, the view stays at the end of the text as it streams in. Dragging the text
 * away from the end stops the following; dragging back to the end (or text that grows to fit)
 * resumes it. Pure: the window scrolls the HTML content to the result and draws `thumb`.
 */
export class TextScroll {
  private top = 0;
  private max = 0;
  private content = 0;
  private following = true;
  private from = 0;

  get position(): number {
    return this.top;
  }

  /** The visible part of the text as fractions of the view's height; null when it all fits. */
  get thumb(): { start: number; size: number } | null {
    if (this.max === 0) return null;
    return { start: this.top / this.content, size: (this.content - this.max) / this.content };
  }

  /** The content's height and the visible height, after either changed. */
  layout(contentPx: number, viewPx: number): void {
    this.content = contentPx;
    this.max = Math.max(0, contentPx - viewPx);
    this.top = this.following ? this.max : Math.min(this.top, this.max);
    if (this.top === this.max && this.max > 0) this.following = true;
  }

  /** A drag on the text starts: later moves are measured from here. */
  beginDrag(): void {
    this.from = this.top;
  }

  /** The finger has moved `upPx` up since `beginDrag`; the text moves with it. */
  dragTo(upPx: number): void {
    this.top = clamp(this.from + upPx, 0, this.max);
    this.following = this.top === this.max;
  }

  /** Show the start and stay there (the newest pictures are at the top). */
  toTop(): void {
    this.following = false;
    this.top = 0;
  }

  /** Follow the end again (a new summary). */
  follow(): void {
    this.following = true;
    this.top = this.max;
  }
}
