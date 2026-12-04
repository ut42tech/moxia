import type { Transcriber, TranscriberSession } from 'agents/voice/types';
import { AUDIO_SAMPLE_RATE, MAX_CAPTION_LENGTH } from '@moxia/protocol';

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

/** An utterance the model has reported something for. */
type Current = { id: string; startedAt: number; interim: string };

/**
 * One participant's speech stream (architecture: Participant). It holds one transcription
 * session while the microphone is on, receives only voiced segments (spec 0005), and turns
 * the model's results into captions and utterances. The model's sessions come from
 * `agents/voice` (its Nova-3 session, on Deepgram's API); a session has no finalize or keep-alive message, so
 * the stream feeds silence for both.
 *
 * An utterance exists only once the model has reported text for it: the client's segments
 * and the model's utterances do not line up (the client keeps sending for 600 ms after the
 * voice falls, and the model often ends the utterance before that), so audio alone never
 * makes a caption or a log entry.
 */
export class SpeechStream {
  private session: TranscriberSession | null = null;
  private current: Current | null = null;
  /** When the audio not yet part of an utterance started. */
  private segmentStartedAt: number | null = null;
  private endTimer: unknown = null;
  private keepAlive: unknown = null;
  private failedAt: number | null = null;
  private closed = false;
  private readonly ended = new Set<() => void>();

  constructor(
    private readonly transcriber: Transcriber,
    private readonly events: SpeechEvents,
    private readonly timers: Timers = realTimers,
  ) {}

  /** A frame of the voiced segment. */
  audio(pcm: ArrayBuffer): void {
    if (this.closed) return;
    const session = this.ensureSession();
    if (session === null) return;
    this.segmentStartedAt ??= this.timers.now();
    // Speaking again after speech end: let the model end the utterance, not the fallback.
    this.clearEndTimer();
    this.feed(session, pcm);
  }

  /** The client's voiced segment ended. */
  speechEnd(): void {
    if (this.session === null) return;
    this.feed(this.session, silence(END_SILENCE_MS));
    if (this.current === null) {
      this.segmentStartedAt = null;
      return;
    }
    if (this.endTimer === null) {
      this.endTimer = this.timers.setTimeout(() => this.fallback(), END_TIMEOUT_MS);
    }
  }

  /** Ends what is in progress (waiting for the model's last result), then closes the session. */
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    if (this.current !== null) {
      const done = new Promise<void>((resolve) => this.ended.add(resolve));
      if (this.session === null) this.end(this.current.interim);
      else this.speechEnd();
      await done;
    }
    this.dropSession();
  }

  private ensureSession(): TranscriberSession | null {
    if (this.session !== null) return this.session;
    if (this.failedAt !== null && this.timers.now() - this.failedAt < RETRY_AFTER_MS) return null;
    this.failedAt = null;
    const session = this.transcriber.createSession({
      onInterim: (text) => {
        if (this.session === session) this.interim(text);
      },
      onUtterance: (text) => {
        if (this.session === session) {
          this.begin();
          this.end(text);
        }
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

  /** The utterance the model is reporting on, started when its audio started. */
  private begin(): Current {
    if (this.current === null) {
      this.current = {
        id: crypto.randomUUID(),
        startedAt: this.segmentStartedAt ?? this.timers.now(),
        interim: '',
      };
      this.segmentStartedAt = null;
    }
    return this.current;
  }

  private interim(text: string): void {
    const current = this.begin();
    current.interim = text;
    this.events.caption({ utteranceId: current.id, text: captionText(text), final: false });
  }

  /** Ends the current utterance with `text`; empty text clears the caption and logs nothing. */
  private end(text: string): void {
    const current = this.current;
    if (current === null) return;
    this.current = null;
    this.clearEndTimer();
    this.events.caption({ utteranceId: current.id, text: captionText(text), final: true });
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

  /**
   * The model gave no utterance after speech end: the last interim text is final. The
   * session still holds its final pieces of that utterance and would repeat them in the
   * next one, so it is replaced.
   */
  private fallback(): void {
    this.endTimer = null;
    if (this.current === null) return;
    this.end(this.current.interim);
    this.dropSession();
  }

  private failed(session: TranscriberSession, error: Error): void {
    if (this.session !== session) return;
    console.error('speech stream failed', error);
    this.dropSession();
    this.failedAt = this.timers.now();
    if (this.current !== null) this.end(this.current.interim);
  }

  private dropSession(): void {
    this.timers.clearTimeout(this.keepAlive);
    this.session?.close();
    this.session = null;
  }

  private clearEndTimer(): void {
    this.timers.clearTimeout(this.endTimer);
    this.endTimer = null;
  }
}

/** The end of a text too long for one caption: the newest words matter most. */
function captionText(text: string): string {
  return text.length > MAX_CAPTION_LENGTH ? text.slice(-MAX_CAPTION_LENGTH) : text;
}
