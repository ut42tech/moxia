/** What the window's Summarize button shows (spec 0009, 0010). */
export interface SummaryButtonLook {
  pointerEvents: 'auto' | 'none';
  /** Dimmed while a summary is written or the session cannot draw the summary. */
  opacity: number;
}

/**
 * The Summarize button's state, remembering what was last applied so the window is only
 * touched when something it shows changes. Takes presses while it shows (pointer events
 * reach hidden objects), no summary is being written and the session can draw the summary.
 */
export class SummaryButton {
  private applied: SummaryButtonLook | null = null;

  /** The look to apply for this state, or null when it is what was last applied. */
  next(state: { shown: boolean; idle: boolean; supported: boolean }): SummaryButtonLook | null {
    const look: SummaryButtonLook = {
      pointerEvents: state.shown && state.idle && state.supported ? 'auto' : 'none',
      opacity: state.idle && state.supported ? 1 : 0.4,
    };
    const last = this.applied;
    if (
      last !== null &&
      last.pointerEvents === look.pointerEvents &&
      last.opacity === look.opacity
    ) {
      return null;
    }
    this.applied = look;
    return look;
  }

  /** Forgets what was applied: the next state is applied whatever it is. */
  reset(): void {
    this.applied = null;
  }
}
