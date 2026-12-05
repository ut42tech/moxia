/**
 * Where the summary's text is scrolled to (design 2026-12-05), in CSS pixels from the top.
 * While following, the view stays at the end of the text as it streams in. ▲ stops the
 * following; scrolling back to the end (▼, or text that grows to fit) resumes it. Pure: the
 * window sets the result on its UIKit scroll container.
 */
export class SummaryScroll {
  private top = 0;
  private max = 0;
  private following = true;

  constructor(private readonly stepPx = 120) {}

  get position(): number {
    return this.top;
  }

  get canUp(): boolean {
    return this.top > 0;
  }

  get canDown(): boolean {
    return this.top < this.max;
  }

  /** The content's height and the visible height, after either changed. */
  layout(contentPx: number, viewPx: number): void {
    this.max = Math.max(0, contentPx - viewPx);
    this.top = this.following ? this.max : Math.min(this.top, this.max);
    if (this.top === this.max) this.following = true;
  }

  up(): void {
    this.top = Math.max(0, this.top - this.stepPx);
    if (this.top < this.max) this.following = false;
  }

  down(): void {
    this.top = Math.min(this.max, this.top + this.stepPx);
    if (this.top === this.max) this.following = true;
  }

  /** Follow the end again (a new summary). */
  follow(): void {
    this.following = true;
    this.top = this.max;
  }
}
