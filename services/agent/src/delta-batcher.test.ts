import { describe, expect, test } from 'vite-plus/test';
import { DeltaBatcher, type Timers } from './delta-batcher';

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
  get pending(): number {
    return this.due.size;
  }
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

/** Lets resolved promises run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup() {
  const timers = new ManualTimers();
  const sent: string[] = [];
  const batcher = new DeltaBatcher(
    async (text) => {
      sent.push(text);
    },
    150,
    timers,
  );
  return { timers, sent, batcher };
}

describe('DeltaBatcher', () => {
  test('sends the first text at once, then only the latest after the interval', async () => {
    const { timers, sent, batcher } = setup();
    batcher.push('a');
    timers.advance(50);
    batcher.push('ab');
    timers.advance(50);
    batcher.push('abc');
    await settle();
    expect(sent).toEqual(['a']);
    timers.advance(49);
    await settle();
    expect(sent).toEqual(['a']);
    timers.advance(1);
    await settle();
    expect(sent).toEqual(['a', 'abc']);
  });

  test('flush sends a pending text and leaves no timer', async () => {
    const { timers, sent, batcher } = setup();
    batcher.push('a');
    batcher.push('ab');
    await batcher.flush();
    expect(sent).toEqual(['a', 'ab']);
    expect(timers.pending).toBe(0);
    timers.advance(1000);
    await settle();
    expect(sent).toEqual(['a', 'ab']);
  });

  test('flush with nothing pending sends nothing', async () => {
    const { sent, batcher } = setup();
    batcher.push('a');
    await batcher.flush();
    await batcher.flush();
    expect(sent).toEqual(['a']);
  });

  test('a slow send defers the next until it finishes', async () => {
    const timers = new ManualTimers();
    const sent: string[] = [];
    let inFlight = 0;
    let most = 0;
    const releases: (() => void)[] = [];
    const batcher = new DeltaBatcher(
      (text) => {
        sent.push(text);
        inFlight++;
        most = Math.max(most, inFlight);
        return new Promise<void>((resolve) =>
          releases.push(() => {
            inFlight--;
            resolve();
          }),
        );
      },
      150,
      timers,
    );
    batcher.push('a');
    batcher.push('ab');
    timers.advance(500);
    await settle();
    expect(sent).toEqual(['a']);
    releases.shift()?.();
    await settle();
    expect(sent).toEqual(['a', 'ab']);
    batcher.push('abc');
    const flushed = batcher.flush();
    await settle();
    expect(sent).toEqual(['a', 'ab']);
    releases.shift()?.();
    await settle();
    expect(sent).toEqual(['a', 'ab', 'abc']);
    releases.shift()?.();
    await flushed;
    expect(most).toBe(1);
  });

  test('flush rejects when a send failed', async () => {
    const timers = new ManualTimers();
    const batcher = new DeltaBatcher(
      async () => {
        throw new Error('room unreachable');
      },
      150,
      timers,
    );
    batcher.push('a');
    await settle();
    await expect(batcher.flush()).rejects.toThrow('room unreachable');
  });
});
