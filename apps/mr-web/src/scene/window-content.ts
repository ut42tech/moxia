import type { SummaryOutput } from '@moxia/protocol';

/** The window's pages (spec 0010, 0011). */
export type Page = 'summary' | 'captions' | 'images' | 'status';

/** A person's latest caption, as the captions page shows it. */
export interface CaptionLine {
  name: string;
  text: string;
  final: boolean;
}

/** What the window draws as HTML now. */
export interface WindowContentState {
  shown: boolean;
  page: Page;
  output: SummaryOutput | null;
  captions: CaptionLine[];
}

/** The HTML to render: the summary, the captions, or nothing (the status page is UIKit). */
export type WindowHtml =
  | { kind: 'none' }
  | { kind: 'summary'; output: SummaryOutput | null }
  | { kind: 'captions'; captions: CaptionLine[] };

/**
 * The window's HTML (spec 0010), remembering what was last rendered so it renders again
 * only when what it draws changes: a new summary output (every output is a new object) on
 * the summary page, captions that changed by value on the captions page, or a change of
 * page or visibility. Other changes in the room, such as heads, render nothing.
 */
export class WindowContent {
  private key: string | null = null;
  private output: SummaryOutput | null = null;

  /** The HTML to render for this state, or null when it is what was last rendered. */
  next(state: WindowContentState): WindowHtml | null {
    const html = this.html(state);
    const key = html.kind === 'captions' ? `captions ${JSON.stringify(html.captions)}` : html.kind;
    const sameOutput = html.kind !== 'summary' || html.output === this.output;
    if (key === this.key && sameOutput) return null;
    this.key = key;
    this.output = html.kind === 'summary' ? html.output : null;
    return html;
  }

  private html({ shown, page, output, captions }: WindowContentState): WindowHtml {
    // The status and images pages are UIKit only.
    if (!shown || page === 'status' || page === 'images') return { kind: 'none' };
    if (page === 'summary') return { kind: 'summary', output };
    return { kind: 'captions', captions };
  }
}
