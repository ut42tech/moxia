/** What the hand panel's summary button shows (spec 0009). */
export interface SummaryButtonLook {
  pointerEvents: 'auto' | 'none';
  /** Dimmed while a summary is written or the session cannot draw the summary panel. */
  opacity: number;
  /** Whether the `SUMMARY NEEDS WEBXR FLAG` line shows. */
  note: boolean;
}

/**
 * The summary button's state on the hand panel, remembering what was last applied so the
 * panel is only touched when something it shows changes. Takes presses while the panel
 * shows (pointer events reach hidden objects), no summary is being written and the session
 * can draw the summary panel.
 */
export class SummaryButton {
  private applied: SummaryButtonLook | null = null;

  /** The look to apply for this state, or null when it is what was last applied. */
  next(state: { shown: boolean; idle: boolean; supported: boolean }): SummaryButtonLook | null {
    const look: SummaryButtonLook = {
      pointerEvents: state.shown && state.idle && state.supported ? 'auto' : 'none',
      opacity: state.idle && state.supported ? 1 : 0.4,
      note: !state.supported,
    };
    const last = this.applied;
    if (
      last !== null &&
      last.pointerEvents === look.pointerEvents &&
      last.opacity === look.opacity &&
      last.note === look.note
    ) {
      return null;
    }
    this.applied = look;
    return look;
  }

  /** Forgets what was applied, so the next state applies in full. */
  forget(): void {
    this.applied = null;
  }
}
