import type { ClientMessage } from '@moxia/protocol';
import { VoiceGate } from './voice-gate';

/** The microphone's state on the panel (spec 0005). */
export type MicState = 'off' | 'on' | 'unavailable';

/** What the controller needs from a microphone; `Microphone` is the real one. */
export type MicSource = {
  /** `off` when the browser needs a user gesture first; `unavailable` when refused or missing. */
  start(): Promise<MicState>;
  stop(): void;
  onFrame(listener: (frame: Int16Array, levelDbfs: number) => void): () => void;
};

type Sender = {
  send(msg: Exclude<ClientMessage, { type: 'hello' }>): void;
  sendAudio(pcm: ArrayBuffer): void;
};

/**
 * Turns the microphone on and off and sends the wearer's voiced segments to the room
 * (spec 0005): `mic` messages, binary audio from the `VoiceGate`, and `speech-end`.
 */
export class MicController {
  state: MicState = 'off';
  /** The latest frame's level in dBFS, for the panel's meter. */
  level = -Infinity;
  private stopFrames: (() => void) | null = null;
  /** The start in progress; repeat callers wait for it. */
  private starting: Promise<void> | null = null;
  /** Bumped by `stop`, so a start that finishes after it releases the microphone. */
  private generation = 0;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly mic: MicSource,
    private readonly room: Sender,
    private readonly gate = new VoiceGate(),
  ) {}

  /** Tries to turn the microphone on; the state says how it went. */
  start(): Promise<void> {
    if (this.state === 'on') return Promise.resolve();
    this.starting ??= this.begin().finally(() => (this.starting = null));
    return this.starting;
  }

  /** Re-sends an on microphone: a `mic` message sent before the room's socket opened is lost. */
  announce(): void {
    if (this.state === 'on') this.room.send({ type: 'mic', on: true });
  }

  private async begin(): Promise<void> {
    const generation = this.generation;
    const state = await this.mic.start();
    if (generation !== this.generation) {
      // Stopped while starting (left mixed reality during the prompt).
      if (state === 'on') this.mic.stop();
      return;
    }
    if (state === 'on') {
      this.room.send({ type: 'mic', on: true });
      this.stopFrames = this.mic.onFrame((frame, level) => {
        this.level = level;
        this.forward(this.gate.push(frame, level));
      });
    }
    this.setState(state);
  }

  /** Ends a segment in progress, tells the room, and releases the microphone. */
  stop(): void {
    this.generation++;
    if (this.state !== 'on') return;
    this.stopFrames?.();
    this.stopFrames = null;
    this.forward(this.gate.flush());
    this.gate.reset();
    this.room.send({ type: 'mic', on: false });
    this.mic.stop();
    this.level = -Infinity;
    this.setState('off');
  }

  /** The panel's button: off when on, otherwise try to turn it on (or wait for a start). */
  async toggle(): Promise<void> {
    if (this.state === 'on') this.stop();
    else await this.start();
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private forward(outputs: ReturnType<VoiceGate['push']>): void {
    for (const out of outputs) {
      if (out.type === 'audio') this.room.sendAudio(out.pcm);
      else this.room.send({ type: 'speech-end' });
    }
  }

  private setState(state: MicState): void {
    this.state = state;
    for (const listener of this.listeners) listener();
  }
}
