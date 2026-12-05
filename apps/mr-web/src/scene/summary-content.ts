import type { AgentOutput } from '@moxia/protocol';

/** What the summary panel draws: whether it shows, and the output it shows (null while hidden). */
export interface SummaryContentState {
  shown: boolean;
  output: AgentOutput | null;
}

/**
 * The summary panel's content (spec 0009), remembering what was last rendered so the panel
 * renders again only when what it draws changes: when it shows or hides, and on each new
 * output while it shows (every output is a new object). Other changes in the room, such as
 * heads and captions, render nothing.
 */
export class SummaryContent {
  private rendered: SummaryContentState | null = null;

  /** The state to render, or null when it is what was last rendered. */
  next({ shown, output }: SummaryContentState): SummaryContentState | null {
    const state = { shown, output: shown ? output : null };
    const last = this.rendered;
    if (last !== null && last.shown === state.shown && last.output === state.output) return null;
    this.rendered = state;
    return state;
  }
}
