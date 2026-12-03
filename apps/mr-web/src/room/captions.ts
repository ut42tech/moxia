import type { CaptionMessage } from '@moxia/protocol';

/** How long a final caption stays (spec 0005). */
export const FINAL_CAPTION_MS = 5000;
/** An interim caption with no update for this long is dropped (its final was lost). */
const STALE_INTERIM_MS = 10_000;

type Entry = { text: string; final: boolean; utteranceId: string; at: number };

/**
 * The latest caption of each connection (spec 0005), without rendering. A final caption
 * shows for five seconds or until that connection's next utterance; an empty final clears
 * its own utterance. An interim caption left without updates for 10 s is dropped.
 */
export class Captions {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly now: () => number = () => performance.now()) {}

  apply({ connectionId, utteranceId, text, final }: CaptionMessage): void {
    if (final && text === '') {
      // Clears only its own utterance, never a newer one that is still showing.
      if (this.entries.get(connectionId)?.utteranceId === utteranceId) {
        this.entries.delete(connectionId);
      }
      return;
    }
    this.entries.set(connectionId, { text, final, utteranceId, at: this.now() });
  }

  /** The caption to show for a connection now, or null. */
  current(connectionId: string): { text: string; final: boolean } | null {
    const entry = this.entries.get(connectionId);
    if (entry === undefined) return null;
    const age = this.now() - entry.at;
    if (age >= (entry.final ? FINAL_CAPTION_MS : STALE_INTERIM_MS)) {
      this.entries.delete(connectionId);
      return null;
    }
    return { text: entry.text, final: entry.final };
  }

  /** Every caption shown now, in the order the connections first spoke. */
  all(): { connectionId: string; text: string; final: boolean }[] {
    return [...this.entries.keys()].flatMap((connectionId) => {
      const caption = this.current(connectionId);
      return caption === null ? [] : [{ connectionId, ...caption }];
    });
  }

  /** Forgets connections that left. */
  keep(present: Set<string>): void {
    for (const id of this.entries.keys()) if (!present.has(id)) this.entries.delete(id);
  }
}
