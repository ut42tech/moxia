/**
 * The one place to tune what counts as the wearer's voice (spec 0005): frames at or above
 * the threshold open the gate; the pre-roll keeps the start of a word, the hang-over keeps
 * short pauses inside one segment. Audio is sent in chunks of `chunkMs`.
 */
export const GATE = { thresholdDbfs: -45, preRollMs: 300, hangOverMs: 600, chunkMs: 100 };

export type GateSettings = typeof GATE;

/** What to send: a chunk of 16 kHz Int16 PCM, or the end of the voiced segment. */
export type GateOutput = { type: 'audio'; pcm: ArrayBuffer } | { type: 'end' };

/**
 * Cuts the wearer's voiced segments out of the microphone's frames by loudness (spec 0005,
 * approach A). Pure: frames and their levels in, what to send out.
 */
export class VoiceGate {
  private readonly preRoll: Int16Array[] = [];
  private pending: Int16Array[] = [];
  private pendingBytes = 0;
  private quietMs = 0;
  private isOpen = false;

  constructor(
    private readonly settings: GateSettings = GATE,
    private readonly frameMs = 20,
  ) {}

  get open(): boolean {
    return this.isOpen;
  }

  /** One frame and its level in dBFS; returns what to send now. */
  push(frame: Int16Array, levelDbfs: number): GateOutput[] {
    const loud = levelDbfs >= this.settings.thresholdDbfs;
    if (!this.isOpen) {
      if (!loud) {
        this.keepPreRoll(frame);
        return [];
      }
      this.isOpen = true;
      const out = this.preRoll.splice(0).flatMap((f) => this.add(f));
      this.quietMs = 0;
      return [...out, ...this.add(frame)];
    }
    this.quietMs = loud ? 0 : this.quietMs + this.frameMs;
    const out = this.add(frame);
    return this.quietMs >= this.settings.hangOverMs ? [...out, ...this.flush()] : out;
  }

  /** Ends an open segment now (microphone off, leaving mixed reality). */
  flush(): GateOutput[] {
    if (!this.isOpen) return [];
    this.isOpen = false;
    this.quietMs = 0;
    const out: GateOutput[] = this.pendingBytes > 0 ? [this.takeChunk()] : [];
    return [...out, { type: 'end' }];
  }

  /** Forgets everything, for a microphone that starts again. */
  reset(): void {
    this.preRoll.length = 0;
    this.pending = [];
    this.pendingBytes = 0;
    this.quietMs = 0;
    this.isOpen = false;
  }

  private keepPreRoll(frame: Int16Array): void {
    this.preRoll.push(frame);
    const keep = Math.floor(this.settings.preRollMs / this.frameMs);
    while (this.preRoll.length > keep) this.preRoll.shift();
  }

  private add(frame: Int16Array): GateOutput[] {
    this.pending.push(frame);
    this.pendingBytes += frame.byteLength;
    const chunkBytes = (frame.byteLength / this.frameMs) * this.settings.chunkMs;
    return this.pendingBytes >= chunkBytes ? [this.takeChunk()] : [];
  }

  private takeChunk(): GateOutput {
    const pcm = new Int16Array(this.pendingBytes / 2);
    let at = 0;
    for (const f of this.pending) {
      pcm.set(f, at);
      at += f.length;
    }
    this.pending = [];
    this.pendingBytes = 0;
    return { type: 'audio', pcm: pcm.buffer };
  }
}
