/** The clock and timers the batcher uses; tests pass their own. */
export type Timers = {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
};

const realTimers: Timers = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as number),
};

/**
 * Sends the latest full text at most once per `ms`, with never two sends in flight. Texts
 * pushed in between replace each other, so only the newest is sent. A failed send is kept
 * and thrown by `flush`.
 */
export class DeltaBatcher {
  private pending: string | null = null;
  private lastSentAt = Number.NEGATIVE_INFINITY;
  private inFlight: Promise<void> | null = null;
  private timer: unknown = null;
  private failure: { error: unknown } | null = null;

  constructor(
    private readonly send: (text: string) => Promise<void>,
    private readonly ms: number,
    private readonly timers: Timers = realTimers,
  ) {}

  push(full: string): void {
    this.pending = full;
    this.schedule();
  }

  /** Sends what is pending after any send in flight, and resolves when all sends are done. */
  async flush(): Promise<void> {
    this.cancelTimer();
    while (this.inFlight !== null) await this.inFlight;
    this.cancelTimer();
    if (this.pending !== null) await this.sendPending();
    if (this.failure !== null) throw this.failure.error;
  }

  private schedule(): void {
    if (this.inFlight !== null || this.timer !== null || this.pending === null) return;
    const wait = this.lastSentAt + this.ms - this.timers.now();
    if (wait <= 0) {
      void this.sendPending();
      return;
    }
    this.timer = this.timers.setTimeout(() => {
      this.timer = null;
      void this.sendPending();
    }, wait);
  }

  private sendPending(): Promise<void> {
    const text = this.pending;
    if (text === null) return Promise.resolve();
    this.pending = null;
    this.lastSentAt = this.timers.now();
    const sending = this.send(text)
      .catch((error: unknown) => {
        this.failure ??= { error };
      })
      .finally(() => {
        this.inFlight = null;
        this.schedule();
      });
    this.inFlight = sending;
    return sending;
  }

  private cancelTimer(): void {
    if (this.timer === null) return;
    this.timers.clearTimeout(this.timer);
    this.timer = null;
  }
}
