import type {
  Transcriber,
  TranscriberSession,
  TranscriberSessionOptions,
} from 'agents/voice/types';

/** One session the fake opened: what it was fed, and its callbacks to push results. */
export type FakeSession = TranscriberSessionOptions & {
  fed: ArrayBuffer[];
  closed: boolean;
};

/** A `Transcriber` that records sessions; tests push results through their callbacks. */
export class FakeTranscriber implements Transcriber {
  readonly sessions: FakeSession[] = [];

  createSession(options: TranscriberSessionOptions = {}): TranscriberSession {
    const record: FakeSession = { ...options, fed: [], closed: false };
    this.sessions.push(record);
    return {
      feed: (chunk) => {
        if (!record.closed) record.fed.push(chunk);
      },
      close: () => {
        record.closed = true;
      },
    };
  }

  get last(): FakeSession {
    const session = this.sessions.at(-1);
    if (session === undefined) throw new Error('no session opened');
    return session;
  }

  /** Bytes fed to the last session, silence included. */
  fedBytes(): number {
    return this.last.fed.reduce((n, chunk) => n + chunk.byteLength, 0);
  }
}
