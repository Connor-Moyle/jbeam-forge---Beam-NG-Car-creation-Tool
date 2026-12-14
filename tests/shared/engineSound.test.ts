import { describe, expect, it } from 'vitest';
import { DEFAULT_DESIGN, DESIGN_PRESETS, EngineDesignSchema, type EngineDesign } from '../../src/shared/powertrain/design';
import { convolve, fft, readWav, simulate, SOUND_RATE, wavFile } from '../../src/shared/sound/engineSim';
import { firingOf, loudness, record, simEngineOf, soundJobs, soundKey } from '../../src/shared/sound/engineVoice';

const design = (id: string): EngineDesign => EngineDesignSchema.parse({ ...DEFAULT_DESIGN, ...DESIGN_PRESETS.find((p) => p.id === id)!.design });

/** How strong each multiple of the crank's speed is in a looping recording, next to the strongest. */
function orders(s: Float32Array, rpm: number, which: readonly number[]): number[] {
  const n = 32768;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = s[i % s.length]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
  fft(re, im, false);
  const at = (hz: number) => {
    const b = Math.round((hz * n) / SOUND_RATE);
    return Math.max(...[-2, -1, 0, 1, 2].map((k) => Math.hypot(re[b + k]!, im[b + k]!)));
  };
  const found = which.map((o) => at((o * rpm) / 60));
  return found.map((x) => x / Math.max(...found));
}

describe('an engine’s sound from its design', () => {
  it('each kind fires when a real one does', () => {
    const of = (id: string) => firingOf(design(id));
    expect(of('i6').map((f) => f.fires)).toEqual([0, 120, 240, 360, 480, 600]);
    expect(of('muscle-v8').map((f) => f.pipe)).toEqual([0, 1, 0, 1, 1, 0, 1, 0]);
    expect(of('v8-flatplane').map((f) => f.pipe)).toEqual([0, 1, 0, 1, 0, 1, 0, 1]);
    expect(of('rotary')).toHaveLength(4);
    expect(simEngineOf(design('electric'))).toBeNull();
  });

  it('the model makes about the pressure a real engine does, and brakes with the throttle shut', () => {
    const e = simEngineOf(design('hot-hatch'))!;
    const na = simEngineOf(design('vtec-i4'))!;
    const full = simulate(na, 5000, 1, 0.3).imep / 1e5;
    expect(full).toBeGreaterThan(8);
    expect(full).toBeLessThan(20);
    expect(simulate(e, 4000, 1, 0.3).imep / 1e5).toBeGreaterThan(full);
    expect(simulate(na, 5000, 0, 0.3).imep).toBeLessThan(0);
  }, 60_000);

  it('a cross-plane V8 burbles between its beats; a four doesn’t', () => {
    const take = (id: string) => readWav(record(design(id), { rpm: 3000, load: 1 })!.exhaust);
    const between = (id: string, beat: number) => {
      const [firing, ...rest] = orders(take(id), 3000, [beat, 0.5, 1, 1.5, 2.5]);
      return Math.max(...rest) / firing!;
    };
    expect(between('muscle-v8', 4)).toBeGreaterThan(2 * between('vtec-i4', 2));
  }, 60_000);

  it('a recording loops without a click, at the same level as the rest', () => {
    const t = record(design('i6'), { rpm: 2500, load: 1 })!;
    for (const bytes of [t.exhaust, t.intake]) {
      const s = readWav(bytes);
      const step = (i: number) => Math.abs(s[(i + 1) % s.length]! - s[i]!);
      const biggest = Math.max(...Array.from({ length: s.length - 1 }, (_, i) => step(i)));
      expect(step(s.length - 1)).toBeLessThanOrEqual(biggest);
      const rms = Math.sqrt(s.reduce((a, x) => a + x * x, 0) / s.length);
      expect(rms).toBeGreaterThan(0.05);
      expect(rms).toBeLessThan(0.21);
      expect(Math.max(...s.map(Math.abs))).toBeLessThan(1);
      // A whole number of cycles: it starts again where the crank is.
      const cycles = (s.length / SOUND_RATE) * (2500 / 120);
      expect(Math.abs(cycles - Math.round(cycles))).toBeLessThan(0.01);
    }
  }, 60_000);

  it('is quieter at idle and off the throttle, as the game’s recordings are', () => {
    const at = (rpm: number, load: 0 | 1) => loudness({ redline: 7000 }, { rpm, load });
    expect(at(700, 0)).toBeLessThan(at(7000, 1) / 6);
    expect(at(4500, 0)).toBeLessThan(at(4500, 1) / 2);
    expect(at(7000, 1)).toBe(1);
  });

  it('covers idle to the limit, on and off the throttle, and the same design is the same sound', () => {
    const d = design('v10');
    const jobs = soundJobs(d);
    expect(jobs.filter((j) => j.load === 1)).toHaveLength(jobs.length / 2);
    expect(Math.min(...jobs.map((j) => j.rpm))).toBeLessThan(d.idle);
    expect(Math.max(...jobs.map((j) => j.rpm))).toBeGreaterThan(d.redline);
    expect(soundKey({ ...d, block: 'iron' })).toBe(soundKey(d));
    expect(soundKey({ ...d, exhaust: 'race' })).not.toBe(soundKey(d));
  });

  it('what goes into a .wav comes out, and hearing a click through a room is the room', () => {
    const s = Float32Array.from({ length: 1000 }, (_, i) => Math.sin(i / 10) / 2);
    expect(Math.max(...readWav(wavFile(s)).map((x, i) => Math.abs(x - s[i]!)))).toBeLessThan(1e-3);
    const click = new Float32Array(500);
    click[10] = 1;
    const heard = convolve(click, Float32Array.from([1, 0.5, -0.25]));
    expect([...heard.slice(9, 14)].map((x) => Math.round(x * 1000) / 1000 + 0)).toEqual([0, 1, 0.5, -0.25, 0]);
  });
});
