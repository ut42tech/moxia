import workletUrl from './pcm-worklet?worker&url';
import type { MicSource, MicState } from './mic-controller';
import { mayStartInMixedReality, queryMicPermission } from './mic-permission';

/** How long a resume may take before the context is taken as needing a user gesture. */
const RESUME_WAIT_MS = 500;

/**
 * The headset's microphone (spec 0005): the browser's echo cancellation, noise suppression
 * and gain control, then 16 kHz Int16 frames from an AudioWorklet. Starting can need a user
 * gesture (mixed reality is entered from the browser's own button, so the first start has
 * none); then `start` answers `off` and a later start from the panel's button works.
 */
export class Microphone implements MicSource {
  private context: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: AudioWorkletNode | null = null;
  private readonly listeners = new Set<(frame: Int16Array, levelDbfs: number) => void>();

  async start(): Promise<MicState> {
    // Never prompt here: in an immersive session Quest Browser leaves the session to show
    // its prompt. The room's 2D page asked already (spec 0005).
    if (this.stream === null && !mayStartInMixedReality(await queryMicPermission())) {
      return 'unavailable';
    }
    try {
      this.stream ??= await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (error) {
      console.warn('microphone unavailable', error);
      return 'unavailable';
    }
    const context = (this.context ??= new AudioContext());
    if (context.state !== 'running') {
      await Promise.race([context.resume(), new Promise((r) => setTimeout(r, RESUME_WAIT_MS))]);
    }
    if (context.state !== 'running') {
      // Release the device: the panel says off, so the headset's microphone must be off too.
      this.stop();
      return 'off';
    }
    if (this.node === null) {
      await context.audioWorklet.addModule(workletUrl);
      const node = new AudioWorkletNode(context, 'moxia-pcm');
      node.port.onmessage = (e: MessageEvent<{ pcm: Int16Array; level: number }>) => {
        for (const listener of this.listeners) listener(e.data.pcm, e.data.level);
      };
      context.createMediaStreamSource(this.stream).connect(node);
      this.node = node;
    }
    return 'on';
  }

  /** Releases the microphone (the headset's indicator goes off). */
  stop(): void {
    this.node?.disconnect();
    this.node = null;
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.stream = null;
    void this.context?.close();
    this.context = null;
  }

  onFrame(listener: (frame: Int16Array, levelDbfs: number) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
