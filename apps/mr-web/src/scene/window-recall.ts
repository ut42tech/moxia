/**
 * A request to bring the user window back in front of the user (spec 0010): the palm's
 * button makes it, and the window takes it on its next frame.
 */
export class WindowRecall {
  private asked = false;

  request(): void {
    this.asked = true;
  }

  /** Whether a request came since the last call. */
  take(): boolean {
    const asked = this.asked;
    this.asked = false;
    return asked;
  }
}
