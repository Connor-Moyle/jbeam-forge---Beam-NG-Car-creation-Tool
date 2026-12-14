import { displacementOf, type EngineDesign } from '../powertrain/design';
import { simulate, synthesize, wavFile, type SimEngine } from './engineSim';
import { EXHAUST_ROOMS } from './exhaustRooms';

/**
 * An engine from the designer, as the sound model needs it: when each cylinder fires and into
 * which exhaust (which is what makes a V8 burble and a flat-plane one scream), its cams, ports,
 * boost and pipes. And the recordings the game needs of it, each a steady note at set revs.
 */

export interface SoundJob {
  rpm: number;
  /** 1: full throttle; 0: off it. */
  load: 0 | 1;
}

export interface SoundTake extends SoundJob {
  exhaust: Uint8Array;
  intake: Uint8Array;
}

/** Firing points in degrees of the 720 the engine takes to fire every cylinder, and the exhaust each goes into. */
export function firingOf(d: Pick<EngineDesign, 'layout' | 'cylinders' | 'redline' | 'cam'>): { fires: number; pipe: number }[] {
  // A rotor fires once a turn of the shaft: two rotors sound like four cylinders.
  const n = d.layout === 'rotary' ? d.cylinders * 2 : d.cylinders;
  const even = (pipe: (i: number) => number) => Array.from({ length: n }, (_, i) => ({ fires: (i * 720) / n, pipe: pipe(i) }));
  if (d.layout === 'inline' || d.layout === 'rotary' || n === 1) return even(() => 0);
  // A narrow V-twin's two bangs come close together, then a gap.
  if (d.layout === 'v' && n === 2) return [{ fires: 0, pipe: 0 }, { fires: 315, pipe: 0 }]; // prettier-ignore
  // A cross-plane V8 fires twice in a row on each side; one built to rev has a flat crank.
  if (d.layout === 'v' && n === 8 && !flatPlane(d)) return even((i) => [0, 1, 0, 1, 1, 0, 1, 0][i]!);
  // A boxer four's two pairs, one after the other: the unequal rumble.
  if (d.layout === 'flat' && n === 4) return even((i) => [0, 0, 1, 1][i]!);
  return even((i) => i % 2);
}

/** A V8 that revs to 8,000 on sporty cams has a flat-plane crank. */
export const flatPlane = (d: Pick<EngineDesign, 'layout' | 'cylinders' | 'redline' | 'cam'>) => d.layout === 'v' && d.cylinders === 8 && d.redline >= 8000 && d.cam >= 0.6;

export function simEngineOf(d: EngineDesign): SimEngine | null {
  if (d.layout === 'electric') return null;
  const rotary = d.layout === 'rotary';
  const firing = firingOf(d);
  const bore = (rotary ? 94 : d.bore) / 1000;
  const stroke = (rotary ? 94 : d.stroke) / 1000;
  const free = { restrictive: 0.55, standard: 0.8, sport: 1, race: 1.25 }[d.exhaust];
  const intake = { economy: 0.7, standard: 0.9, sport: 1.1, itb: 1.5 }[d.intake];
  const litres = displacementOf(d);
  const pipes = [...new Set(firing.map((f) => f.pipe))].sort();
  // Open headers are equal in length; a cast manifold's runners aren't, and that's half of an engine's character.
  const uneven = { restrictive: 0.07, standard: 0.06, sport: 0.04, race: 0.01 }[d.exhaust];
  const forced = d.aspiration === 'na' ? 0 : d.boost / 14.5;
  return {
    bore,
    stroke,
    compression: rotary ? 9.4 : d.compression,
    cylinders: firing.map((f, i) => ({ ...f, header: 0.08 + uneven * ((i * 3) % 4) + (d.layout === 'flat' && d.cylinders === 4 && f.pipe ? 0.25 * uneven * 10 : 0) })),
    pipes: pipes.map((i) => (d.exhaust === 'race' ? 1.4 : 2.5) + i * (d.exhaust === 'race' ? 0.05 : 0.35)),
    duration: rotary ? 300 : 192 + 84 * d.cam,
    lift: (rotary ? 480 : 330 + 270 * d.cam) * (d.valves >= 4 ? 0.85 : 1),
    separation: rotary ? 106 : 116 - 10 * d.cam,
    ports: (rotary ? 1.3 : ({ 2: 1, 3: 1.15, 4: 1.35, 5: 1.4 }[d.valves] ?? 1)) * (d.valvetrain === 'dohc' ? 1.05 : 1),
    breathing: (intake * Math.max(0.6, litres)) / 5.3,
    outlet: (free * Math.max(0.6, litres)) / (5.3 * Math.max(1, pipes.length / 2)),
    boost: forced,
    diesel: d.fuel === 'diesel',
    redline: d.redline,
    seed: Math.round(litres * 1000) + d.cylinders,
  };
}

/** The revs to record: from just under idle to just past the limit, each a sixth or so above the last. */
export function soundJobs(d: Pick<EngineDesign, 'idle' | 'redline'>): SoundJob[] {
  const low = Math.max(400, d.idle * 0.9);
  const high = Math.max(low * 1.5, d.redline * 1.04);
  const n = Math.min(18, Math.max(6, Math.ceil(Math.log(high / low) / Math.log(1.17)) + 1));
  const revs = Array.from({ length: n }, (_, i) => Math.round(low * Math.pow(high / low, i / (n - 1))));
  return ([0, 1] as const).flatMap((load) => revs.map((rpm) => ({ rpm, load })));
}

/** What of a design can be heard: the same text means the same sound. */
export function soundKey(d: EngineDesign): string {
  const { layout, cylinders, bore, stroke, valvetrain, valves, cam, compression, aspiration, boost, fuel, intake, exhaust, redline, idle } = d;
  return [layout, cylinders, bore, stroke, valvetrain, valves, cam, compression, aspiration === 'na' ? 0 : boost, fuel === 'diesel' ? 'd' : 'p', intake, exhaust, redline, idle].join(' ');
}

function room(id: EngineDesign['exhaust']): Float32Array {
  const raw = atob(EXHAUST_ROOMS[id]);
  return Float32Array.from({ length: raw.length / 2 }, (_, i) => ((((raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8)) << 16) >> 16) / 32768));
}

/** Evened to a level, with nothing over the top: gently squashed where it would be. */
function levelled(s: Float32Array, rms: number): Float32Array {
  let sum = 0;
  for (const x of s) sum += x * x;
  const k = rms / Math.max(1e-12, Math.sqrt(sum / s.length));
  return s.map((x) => {
    const y = x * k;
    const a = Math.abs(y);
    return a <= 0.6 ? y : Math.sign(y) * (0.6 + 0.36 * Math.tanh((a - 0.6) / 0.36));
  });
}

const SECONDS = 1.1;
/** How loud a recording at the limit is: as the game's own V8 (measured in the game, in the same car). */
const LOUD = 0.21;

/** Next to that, at other revs: the game's recordings are far quieter at idle and off the throttle (measured the same way). */
export function loudness(d: Pick<EngineDesign, 'redline'>, job: SoundJob): number {
  const revs = Math.min(1, job.rpm / d.redline);
  return job.load ? 0.08 + 0.92 * revs : 0.04 + 0.34 * revs;
}

export function record(d: EngineDesign, job: SoundJob): SoundTake | null {
  const engine = simEngineOf(d);
  if (!engine) return null;
  const p = simulate(engine, job.rpm, job.load, SECONDS);
  const open = { restrictive: 0.4, standard: 0.5, sport: 0.6, race: 0.7 }[d.exhaust];
  const exhaust = synthesize(p.exhaust, p.loop, p.lead, { room: room(d.exhaust), hiss: 0.9, jitter: open, edge: 0.01 }, engine.seed + job.rpm);
  const level = LOUD * loudness(d, job);
  const intake = synthesize([p.intake], p.loop, p.lead, { room: new Float32Array(), hiss: d.intake === 'itb' ? 0.35 : 0.5, jitter: 0.4, edge: 0.004 }, engine.seed + job.rpm + 1);
  return { ...job, exhaust: wavFile(levelled(exhaust, level)), intake: wavFile(levelled(intake, level)) };
}
