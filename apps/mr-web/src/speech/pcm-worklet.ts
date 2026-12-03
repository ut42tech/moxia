/**
 * Runs in the AudioWorklet scope (loaded by `Microphone`): turns the microphone's input at
 * the context's rate into 20 ms frames of 16 kHz mono Int16 PCM, each with its RMS level in
 * dBFS, and posts them to the main thread.
 */

// The worklet scope's globals; the DOM lib does not declare them.
declare const sampleRate: number;
declare function registerProcessor(name: string, processor: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

const TARGET_RATE = 16000;
const FRAME_SAMPLES = 320; // 20 ms at 16 kHz

class PcmProcessor extends AudioWorkletProcessor {
  private readonly step = sampleRate / TARGET_RATE;
  /** Position in the input of the next output sample, relative to the current block. */
  private position = 0;
  private frame = new Float32Array(FRAME_SAMPLES);
  private filled = 0;

  process(inputs: Float32Array[][]): boolean {
    const input = inputs[0]?.[0];
    if (input === undefined) return true;
    // Linear interpolation; the browser's noise suppression already removed most energy
    // above 8 kHz, so no separate low-pass filter.
    while (this.position < input.length) {
      const i = Math.floor(this.position);
      const t = this.position - i;
      const a = input[i] ?? 0;
      const b = input[i + 1] ?? a;
      this.frame[this.filled++] = a + (b - a) * t;
      if (this.filled === FRAME_SAMPLES) this.post();
      this.position += this.step;
    }
    this.position -= input.length;
    return true;
  }

  private post(): void {
    const pcm = new Int16Array(FRAME_SAMPLES);
    let sum = 0;
    for (let i = 0; i < FRAME_SAMPLES; i++) {
      const s = Math.max(-1, Math.min(1, this.frame[i] ?? 0));
      sum += s * s;
      pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    const rms = Math.sqrt(sum / FRAME_SAMPLES);
    const level = rms > 0 ? 20 * Math.log10(rms) : -Infinity;
    this.port.postMessage({ pcm, level }, [pcm.buffer]);
    this.filled = 0;
  }
}

registerProcessor('moxia-pcm', PcmProcessor);
