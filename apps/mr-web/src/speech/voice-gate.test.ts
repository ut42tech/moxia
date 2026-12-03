import { describe, expect, test } from 'vite-plus/test';
import { GATE, VoiceGate, type GateOutput } from './voice-gate';

const FRAME_BYTES = 640; // 20 ms at 16 kHz, Int16
const frame = (fill = 1) => new Int16Array(FRAME_BYTES / 2).fill(fill);
const LOUD = -20;
const QUIET = -60;

function run(gate: VoiceGate, levels: number[]): GateOutput[] {
  return levels.flatMap((level) => gate.push(frame(), level));
}
const audioBytes = (out: GateOutput[]) =>
  out.reduce((n, o) => n + (o.type === 'audio' ? o.pcm.byteLength : 0), 0);
const quiet = (n: number) => Array<number>(n).fill(QUIET);
const loud = (n: number) => Array<number>(n).fill(LOUD);

describe('VoiceGate', () => {
  test('the settings are one object: −45 dBFS, 300 ms pre-roll, 600 ms hang-over', () => {
    expect(GATE).toEqual({ thresholdDbfs: -45, preRollMs: 300, hangOverMs: 600, chunkMs: 100 });
  });

  test('quiet frames send nothing', () => {
    const gate = new VoiceGate();
    expect(run(gate, quiet(100))).toEqual([]);
    expect(gate.open).toBe(false);
  });

  test('speech opens the gate and sends 300 ms of pre-roll first, in 100 ms chunks', () => {
    const gate = new VoiceGate();
    run(gate, quiet(20));
    const out = gate.push(frame(7), LOUD);
    expect(gate.open).toBe(true);
    // 15 pre-roll frames + the loud one: three full chunks now, one frame pending.
    expect(out.map((o) => o.type)).toEqual(['audio', 'audio', 'audio']);
    for (const o of out) expect(o.type === 'audio' && o.pcm.byteLength).toBe(3200);
    const flushed = gate.flush();
    expect(audioBytes(flushed)).toBe(FRAME_BYTES);
    expect(flushed.at(-1)).toEqual({ type: 'end' });
  });

  test('600 ms of quiet after speech is still sent, then the segment ends', () => {
    const gate = new VoiceGate();
    run(gate, loud(5));
    const tail = run(gate, quiet(30));
    expect(tail.at(-1)).toEqual({ type: 'end' });
    expect(audioBytes(tail)).toBe(30 * FRAME_BYTES);
    expect(gate.open).toBe(false);
    expect(run(gate, quiet(10))).toEqual([]);
  });

  test('speech again within the hang-over continues the segment', () => {
    const gate = new VoiceGate();
    run(gate, loud(5));
    const out = run(gate, [...quiet(29), ...loud(1), ...quiet(29)]);
    expect(out.some((o) => o.type === 'end')).toBe(false);
    expect(gate.open).toBe(true);
  });

  test('the threshold is inclusive', () => {
    const gate = new VoiceGate();
    gate.push(frame(), GATE.thresholdDbfs);
    expect(gate.open).toBe(true);
  });

  test('flush while closed sends nothing', () => {
    const gate = new VoiceGate();
    run(gate, quiet(20));
    expect(gate.flush()).toEqual([]);
  });

  test('audio chunks carry the frames in order', () => {
    const gate = new VoiceGate({ ...GATE, preRollMs: 0 });
    const out = [1, 2, 3, 4, 5].flatMap((n) => gate.push(frame(n), LOUD));
    expect(out).toHaveLength(1);
    const pcm = out[0]?.type === 'audio' ? new Int16Array(out[0].pcm) : new Int16Array();
    expect([pcm[0], pcm[320], pcm[640], pcm[960], pcm[1280]]).toEqual([1, 2, 3, 4, 5]);
  });
});
