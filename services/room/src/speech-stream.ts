import type { Transcriber, TranscriberSession } from 'agents/voice/types';
import { AUDIO_SAMPLE_RATE } from '@moxia/protocol';

/** What a speech stream reports: captions for everyone, and utterances for the log. */
export type SpeechEvents = {
  caption(caption: { utteranceId: string; text: string; final: boolean }): void;
  utterance(utterance: { id: string; startedAt: number; endedAt: number; text: string }): void;
};

/** The clock and timers a stream uses; tests drive them by hand. */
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

const silence = (ms: number) => new ArrayBuffer((AUDIO_SAMPLE_RATE / 1000) * ms * 2);

/** Fed on speech end, so the model's endpointing (300 ms) ends the utterance. */
const END_SILENCE_MS = 500;
/** Fed after this long without audio; the model closes a stream after about 10 s. */
const KEEP_ALIVE_AFTER_MS = 5000;
const KEEP_ALIVE_MS = 100;
/** How long to wait for the model's utterance after speech end before using the interim. */
const END_TIMEOUT_MS = 3000;
/** After a failed session, frames are dropped this long before a new session is tried. */
const RETRY_AFTER_MS = 3000;

type Current = { id: string; startedAt: number; interim: string; endTimer: unknown };

/**
 * One participant's speech stream (architecture: Participant). It holds one transcription
 * session while the microphone is on, receives only voiced segments (spec 0005), and turns
 * the model's results into captions and utterances. The model's sessions come from
 * `agents/voice` (Workers AI Nova-3); a session has no finalize or keep-alive message, so
 * the stream feeds silence for both.
 */
export class SpeechStream {
  private session: TranscriberSession | null = null;
  private current: Current | null = null;
  private keepAlive: unknown = null;
  private failedAt: number | null = null;
  private closed = false;
  private readonly ended = new Set<() => void>();

  constructor(
    private readonly transcriber: Transcriber,
    private readonly events: SpeechEvents,
    private readonly timers: Timers = realTimers,
  ) {}

  /** A frame of the voiced segment; the first one after an utterance starts the next. */
  audio(pcm: ArrayBuffer): void {
    if (this.closed) return;
    const session = this.ensureSession();
    if (session === null) return;
    if (this.current === null) {
      this.current = {
        id: crypto.randomUUID(),
        startedAt: this.timers.now(),
        interim: '',
        endTimer: null,
      };
    }
    this.feed(session, pcm);
  }

  /** The client's voiced segment ended. */
  speechEnd(): void {
    const current = this.current;
    if (current === null || this.session === null || current.endTimer !== null) return;
    this.feed(this.session, silence(END_SILENCE_MS));
    current.endTimer = this.timers.setTimeout(() => this.end(current.interim), END_TIMEOUT_MS);
  }

  /** Ends what is in progress (waiting for the model's last result), then closes the session. */
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    if (this.current !== null) {
      const done = new Promise<void>((resolve) => this.ended.add(resolve));
      this.speechEnd();
      if (this.current !== null && this.session === null) this.end(this.current.interim);
      await done;
    }
    this.timers.clearTimeout(this.keepAlive);
    this.session?.close();
    this.session = null;
  }

  private ensureSession(): TranscriberSession | null {
    if (this.session !== null) return this.session;
    if (this.failedAt !== null && this.timers.now() - this.failedAt < RETRY_AFTER_MS) return null;
    this.failedAt = null;
    const session = this.transcriber.createSession({
      onInterim: (text) => this.interim(session, text),
      onUtterance: (text) => {
        if (this.session === session) this.end(text);
      },
      onFatalError: (error) => this.failed(session, error),
    });
    this.session = session;
    return session;
  }

  private feed(session: TranscriberSession, pcm: ArrayBuffer): void {
    session.feed(pcm);
    this.timers.clearTimeout(this.keepAlive);
    this.keepAlive = this.timers.setTimeout(() => {
      if (this.session === session) this.feed(session, silence(KEEP_ALIVE_MS));
    }, KEEP_ALIVE_AFTER_MS);
  }

  private interim(session: TranscriberSession, text: string): void {
    const current = this.current;
    if (this.session !== session || current === null) return;
    current.interim = text;
    this.events.caption({ utteranceId: current.id, text, final: false });
  }

  /** Ends the current utterance with `text`; empty text clears the caption and logs nothing. */
  private end(text: string): void {
    const current = this.current;
    if (current === null) return;
    this.current = null;
    this.timers.clearTimeout(current.endTimer);
    this.events.caption({ utteranceId: current.id, text, final: true });
    if (text !== '') {
      this.events.utterance({
        id: current.id,
        startedAt: current.startedAt,
        endedAt: this.timers.now(),
        text,
      });
    }
    for (const resolve of this.ended) resolve();
    this.ended.clear();
  }

  private failed(session: TranscriberSession, error: Error): void {
    if (this.session !== session) return;
    console.error('speech stream failed', error);
    this.session = null;
    this.failedAt = this.timers.now();
    this.timers.clearTimeout(this.keepAlive);
    session.close();
    if (this.current !== null) this.end(this.current.interim);
  }
}
