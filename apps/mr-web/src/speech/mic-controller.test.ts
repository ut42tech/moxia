import { expect, test } from 'vite-plus/test';
import type { ClientMessage } from '@moxia/protocol';
import { MicController, type MicSource } from './mic-controller';

const LOUD = -20;
const QUIET = -60;
const frame = () => new Int16Array(320);

/** A microphone the test drives: `start` answers `result`, `emit` sends a frame. */
class FakeMic implements MicSource {
  result: 'on' | 'off' | 'unavailable' = 'on';
  stopped = 0;
  private listener: ((frame: Int16Array, level: number) => void) | null = null;
  async start() {
    return this.result;
  }
  stop() {
    this.stopped++;
  }
  onFrame(listener: (frame: Int16Array, level: number) => void) {
    this.listener = listener;
    return () => (this.listener = null);
  }
  emit(level: number, n = 1) {
    for (let i = 0; i < n; i++) this.listener?.(frame(), level);
  }
}

function setup() {
  const mic = new FakeMic();
  const sent: (Exclude<ClientMessage, { type: 'hello' }> | ArrayBuffer)[] = [];
  const controller = new MicController(mic, {
    send: (m) => sent.push(m),
    sendAudio: (pcm) => sent.push(pcm),
  });
  const kinds = () => sent.map((m) => (m instanceof ArrayBuffer ? 'audio' : m.type));
  return { mic, sent, controller, kinds };
}

test('start turns the microphone on and tells the room', async () => {
  const { controller, sent } = setup();
  await controller.start();
  expect(controller.state).toBe('on');
  expect(sent).toEqual([{ type: 'mic', on: true }]);
});

test.each(['off', 'unavailable'] as const)('a start that ends %s sends nothing', async (result) => {
  const { controller, mic, sent } = setup();
  mic.result = result;
  await controller.start();
  expect(controller.state).toBe(result);
  expect(sent).toEqual([]);
});

test('loud frames are sent as audio, quiet ones are not', async () => {
  const { controller, mic, kinds } = setup();
  await controller.start();
  mic.emit(QUIET, 20);
  expect(kinds()).toEqual(['mic']);
  mic.emit(LOUD, 5);
  expect(kinds().filter((k) => k === 'audio').length).toBeGreaterThan(0);
  expect(controller.level).toBe(LOUD);
});

test('stopping mid-segment sends the rest, then speech-end, then mic off', async () => {
  const { controller, mic, kinds } = setup();
  await controller.start();
  mic.emit(LOUD, 7);
  controller.stop();
  const tail = kinds().slice(-3);
  expect(tail).toEqual(['audio', 'speech-end', 'mic']);
  expect(controller.state).toBe('off');
  expect(mic.stopped).toBe(1);
});

test('toggle turns it off and on again', async () => {
  const { controller, sent } = setup();
  await controller.start();
  await controller.toggle();
  expect(controller.state).toBe('off');
  await controller.toggle();
  expect(controller.state).toBe('on');
  expect(sent.filter((m) => !(m instanceof ArrayBuffer))).toEqual([
    { type: 'mic', on: true },
    { type: 'mic', on: false },
    { type: 'mic', on: true },
  ]);
});

test('tells its listeners when the state changes', async () => {
  const { controller } = setup();
  let changes = 0;
  controller.onChange(() => changes++);
  await controller.start();
  controller.stop();
  expect(changes).toBe(2);
});

/** A microphone whose start the test finishes by hand. */
class SlowMic extends FakeMic {
  starts = 0;
  private finish: ((state: 'on' | 'off' | 'unavailable') => void) | null = null;
  override start() {
    this.starts++;
    return new Promise<'on' | 'off' | 'unavailable'>((resolve) => (this.finish = resolve));
  }
  done(state: 'on' | 'off' | 'unavailable' = 'on') {
    this.finish?.(state);
  }
}

function slowSetup() {
  const mic = new SlowMic();
  const sent: unknown[] = [];
  const controller = new MicController(mic, {
    send: (m) => sent.push(m),
    sendAudio: (pcm) => sent.push(pcm),
  });
  return { mic, sent, controller };
}

test('a second start while one is pending waits for it instead of starting again', async () => {
  const { mic, controller, sent } = slowSetup();
  const first = controller.start();
  const second = controller.toggle();
  mic.done('on');
  await Promise.all([first, second]);
  expect(mic.starts).toBe(1);
  expect(controller.state).toBe('on');
  expect(sent).toEqual([{ type: 'mic', on: true }]);
});

test('stop while a start is pending releases the microphone once it arrives', async () => {
  const { mic, controller, sent } = slowSetup();
  const starting = controller.start();
  controller.stop();
  mic.done('on');
  await starting;
  expect(controller.state).toBe('off');
  expect(mic.stopped).toBe(1);
  expect(sent).toEqual([]);
});

test('frames after stop and start again start without old pre-roll', async () => {
  const { controller, mic, sent } = setup();
  await controller.start();
  mic.emit(-60, 15);
  controller.stop();
  sent.length = 0;
  await controller.start();
  mic.emit(-20, 1);
  const audio = sent.filter((m) => m instanceof ArrayBuffer) as ArrayBuffer[];
  expect(audio.reduce((n, a) => n + a.byteLength, 0)).toBe(0);
});

test('announce re-sends an on microphone, for a room joined after it started', async () => {
  const { controller, sent } = setup();
  controller.announce();
  expect(sent).toEqual([]);
  await controller.start();
  controller.announce();
  expect(sent).toEqual([
    { type: 'mic', on: true },
    { type: 'mic', on: true },
  ]);
});
