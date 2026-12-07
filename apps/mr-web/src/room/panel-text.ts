/** The Status page's texts, drawn by UIKit: with `ui-strings.ts`, the source of the atlas (ADR 0032). */
import type { MicState } from '../speech/mic-controller';
import type { StatusInput } from './room-status';
import type { Alignment } from './shared-space';

const PANEL_MIC: Record<MicState, string> = {
  on: 'MIC ON',
  off: 'MIC OFF - press to turn on',
  unavailable: 'MIC UNAVAILABLE',
};

const PANEL_STATES: Record<Alignment, string> = {
  local: 'NOT CO-LOCATED',
  pending: 'ALIGNING',
  aligned: 'ALIGNED (shared)',
};

/**
 * The user window's Status page text (spec 0010). ASCII only: UIKit's font has no Japanese
 * glyphs, so it shows the state, the UUID and a head count; the names are on the page's
 * status view.
 */
export function panelText(s: StatusInput): {
  state: string;
  uuid: string;
  people: string;
  mic: string;
  depth: string;
} {
  return {
    mic: s.mic === null ? 'MIC -' : PANEL_MIC[s.mic],
    depth: s.depth === null ? 'DEPTH -' : s.depth ? 'DEPTH ON' : 'DEPTH OFF',
    state: s.alignment === null ? 'NOT IN MR' : PANEL_STATES[s.alignment],
    uuid: `space ${s.uuid ?? '-'}`,
    people:
      s.hello instanceof Error
        ? 'disconnected'
        : s.participants === null
          ? 'joining...'
          : `${s.participants.length} in room`,
  };
}
