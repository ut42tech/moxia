import { describe, expect, test } from 'vite-plus/test';
import { FakeTranscriber } from '../test/fake-transcriber';
import { SpeechStream, type SpeechEvents, type Timers } from './speech-stream';

/** Timers driven by the test: `advance(ms)` runs what is due. */
class ManualTimers implements Timers {
  time = 1000;
  private next = 1;
  private readonly due = new Map<number, { at: number; fn: () => void }>();
  now = () => this.time;
  setTimeout = (fn: () => void, ms: number) => {
    const id = this.next++;
    this.due.set(id, { at: this.time + ms, fn });
    return id;
  };
  clearTimeout = (id: unknown) => {
    this.due.delete(id as number);
  };
  advance(ms: number): void {
    const end = this.time + ms;
    for (;;) {
      const [id, timer] = [...this.due].sort((a, b) => a[1].at - b[1].at)[0] ?? [];
      if (id === undefined || timer === undefined || timer.at > end) break;
      this.due.delete(id);
      this.time = timer.at;
      timer.fn();
    }
    this.time = end;
  }
}

function setup() {
  const transcriber = new FakeTranscriber();
  const timers = new ManualTimers();
  const captions: { utteranceId: string; text: string; final: boolean }[] = [];
  const utterances: { id: string; startedAt: number; endedAt: number; text: string }[] = [];
  const events: SpeechEvents = {
    caption: (c) => captions.push(c),
    utterance: (u) => utterances.push(u),
  };
  const stream = new SpeechStream(transcriber, events, timers);
  return { transcriber, timers, captions, utterances, stream };
}

const frame = (ms = 100) => new ArrayBuffer((16000 / 1000) * ms * 2);

describe('SpeechStream', () => {
  test('opens one session on the first frame and feeds it', () => {
    const { transcriber, stream } = setup();
    stream.audio(frame());
    stream.audio(frame());
    expect(transcriber.sessions).toHaveLength(1);
    expect(transcriber.fedBytes()).toBe(6400);
  });

  test('interim results become captions of one utterance', () => {
    const { transcriber, stream, captions } = setup();
    stream.audio(frame());
    transcriber.last.onInterim?.('こんに');
    transcriber.last.onInterim?.('こんにちは');
    expect(captions).toEqual([
      { utteranceId: expect.any(String), text: 'こんに', final: false },
      { utteranceId: captions[0]?.utteranceId, text: 'こんにちは', final: false },
    ]);
  });

  test('an utterance ends with a final caption and one log entry with its times', () => {
    const { transcriber, timers, stream, captions, utterances } = setup();
    stream.audio(frame());
    timers.advance(1500);
    transcriber.last.onUtterance?.('こんにちは');
    expect(captions.at(-1)).toEqual({
      utteranceId: expect.any(String),
      text: 'こんにちは',
      final: true,
    });
    expect(utterances).toEqual([
      { id: captions.at(-1)?.utteranceId, startedAt: 1000, endedAt: 2500, text: 'こんにちは' },
    ]);
  });

  test('audio after an utterance ended starts a new one', () => {
    const { transcriber, stream, utterances } = setup();
    stream.audio(frame());
    transcriber.last.onUtterance?.('一つ目');
    stream.audio(frame());
    transcriber.last.onUtterance?.('二つ目');
    expect(utterances.map((u) => u.text)).toEqual(['一つ目', '二つ目']);
    expect(utterances[0]?.id).not.toBe(utterances[1]?.id);
  });

  test('speech end feeds 500 ms of silence so the model ends the utterance', () => {
    const { transcriber, stream } = setup();
    stream.audio(frame());
    stream.speechEnd();
    expect(transcriber.fedBytes()).toBe(3200 + 16000);
  });

  test('without an utterance 3 s after speech end, the last interim text is final', () => {
    const { transcriber, timers, stream, captions, utterances } = setup();
    stream.audio(frame());
    transcriber.last.onInterim?.('途中まで');
    stream.speechEnd();
    timers.advance(2999);
    expect(utterances).toEqual([]);
    timers.advance(1);
    expect(captions.at(-1)).toMatchObject({ text: '途中まで', final: true });
    expect(utterances.map((u) => u.text)).toEqual(['途中まで']);
  });

  test('nothing recognised: no caption at all and nothing logged', () => {
    const { timers, stream, captions, utterances } = setup();
    stream.audio(frame());
    stream.speechEnd();
    timers.advance(3000);
    expect(captions).toEqual([]);
    expect(utterances).toEqual([]);
  });

  test('trailing audio after the model ended the utterance makes no phantom utterance', () => {
    const { transcriber, timers, stream, captions, utterances } = setup();
    stream.audio(frame());
    transcriber.last.onInterim?.('こんにちは');
    transcriber.last.onUtterance?.('こんにちは');
    stream.audio(frame()); // the client's hang-over, after the model's final
    stream.speechEnd();
    timers.advance(10_000);
    expect(captions.filter((c) => c.final)).toEqual([
      { utteranceId: captions[0]?.utteranceId, text: 'こんにちは', final: true },
    ]);
    expect(utterances.map((u) => u.text)).toEqual(['こんにちは']);
  });

  test('speaking again soon after an utterance is one new utterance, not cut short', () => {
    const { transcriber, timers, stream, utterances } = setup();
    stream.audio(frame());
    transcriber.last.onUtterance?.('一つ目');
    stream.audio(frame());
    stream.speechEnd();
    timers.advance(1000);
    stream.audio(frame()); // speaks again within 3 s
    transcriber.last.onInterim?.('二つ');
    timers.advance(2500);
    transcriber.last.onUtterance?.('二つ目');
    expect(utterances.map((u) => u.text)).toEqual(['一つ目', '二つ目']);
  });

  test('after a fallback final the session is replaced, so old pieces are not repeated', () => {
    const { transcriber, timers, stream } = setup();
    stream.audio(frame());
    transcriber.last.onInterim?.('途中');
    stream.speechEnd();
    timers.advance(3000);
    expect(transcriber.last.closed).toBe(true);
    stream.audio(frame());
    expect(transcriber.sessions).toHaveLength(2);
  });

  test('a caption longer than 2000 characters keeps its end; the log keeps all of it', () => {
    const { transcriber, stream, captions, utterances } = setup();
    const long = 'あ'.repeat(2500) + 'おわり';
    stream.audio(frame());
    transcriber.last.onUtterance?.(long);
    const text = captions.at(-1)?.text ?? '';
    expect(text.length).toBe(2000);
    expect(text.endsWith('おわり')).toBe(true);
    expect(utterances[0]?.text).toBe(long);
  });

  test('keeps the session alive with 100 ms of silence after 5 s without audio', () => {
    const { transcriber, timers, stream } = setup();
    stream.audio(frame());
    timers.advance(4999);
    expect(transcriber.fedBytes()).toBe(3200);
    timers.advance(1);
    expect(transcriber.fedBytes()).toBe(6400);
    timers.advance(5000);
    expect(transcriber.fedBytes()).toBe(9600);
  });

  test('close ends a pending utterance, logs it once and closes the session', async () => {
    const { transcriber, stream, utterances } = setup();
    stream.audio(frame());
    transcriber.last.onInterim?.('さようなら');
    const closing = stream.close();
    transcriber.last.onUtterance?.('さようなら');
    await closing;
    expect(utterances.map((u) => u.text)).toEqual(['さようなら']);
    expect(transcriber.last.closed).toBe(true);
  });

  test('close without an utterance in progress closes at once', async () => {
    const { transcriber, stream } = setup();
    stream.audio(frame());
    transcriber.last.onUtterance?.('完了');
    await stream.close();
    expect(transcriber.last.closed).toBe(true);
  });

  test('a fatal error drops the session; the next frame within 3 s is dropped, later ones reopen', () => {
    const { transcriber, timers, stream } = setup();
    stream.audio(frame());
    transcriber.last.onFatalError?.(new Error('quota'));
    stream.audio(frame());
    expect(transcriber.sessions).toHaveLength(1);
    timers.advance(3000);
    stream.audio(frame());
    expect(transcriber.sessions).toHaveLength(2);
  });

  test('a fatal error mid-utterance ends it with what was recognised', () => {
    const { transcriber, stream, utterances } = setup();
    stream.audio(frame());
    transcriber.last.onInterim?.('ここまで');
    transcriber.last.onFatalError?.(new Error('closed'));
    expect(utterances.map((u) => u.text)).toEqual(['ここまで']);
  });
});
