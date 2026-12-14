/**
 * An engine's own sound, worked out from how it's built: gas flows through its throttle, ports,
 * cylinders and exhaust, the mixture burns, and what the exhaust hears becomes the recording.
 *
 * The gas, combustion and synthesizer model is a TypeScript port of Engine Simulator
 * (https://github.com/ange-yaghi/engine-sim), Copyright 2022 AngeTheGreat (Ange Yaghi), used under
 * the MIT licence (see src/shared/credits.ts). The crank here turns at a set speed, so each
 * recording is one steady note that loops; the original solves the crank's motion too.
 */

const PI = Math.PI;
const R = 8.31446261815324;
const ATM = 101_325;
const ROOM = 298.15;
const AIR = 0.02897; // kg/mol
const INCH = 0.0254;
const SCFM = (0.002641 * 453.59237) / 60; // mol/s
const DOF = 5;
const HCR = 1 + 2 / DOF;
const CHOKED = Math.pow(2 / (HCR + 1), HCR / (HCR - 1));
const CHOKED_FLOW = Math.sqrt(HCR) * Math.pow(2 / (HCR + 1), (HCR + 1) / (2 * (HCR - 1)));
const FLUID_STEPS = 8;
const STEP_RATE = 10_000;
export const SOUND_RATE = 44_100;

const clamp = (v: number, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);

/** The same engine always makes the same recording. */
function randomFrom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How much gas a port passes for the pressure across it, from a flow bench figure. */
function flowConstant(flow: number, drop: number): number {
  const ratio = (ATM - drop) / ATM;
  let rate = CHOKED_FLOW;
  if (ratio > CHOKED) rate = Math.sqrt(((2 * HCR) / (HCR - 1)) * (1 - Math.pow(ratio, (HCR - 1) / HCR))) * Math.pow(ratio, 1 / HCR);
  return flow / ((rate * ATM) / Math.sqrt(R * ROOM));
}
const IN_HG = 3386.3886666666713;
const kPort = (scfm: number) => flowConstant(scfm * SCFM, 28 * IN_HG * 0.0734824);
const kCarb = (scfm: number) => flowConstant(scfm * SCFM, 1.5 * IN_HG);

/** A body of gas: how much, how hot, how fast it moves, and what's in it. */
class Gas {
  n = 0;
  e = 0;
  mx = 0;
  my = 0;
  fuel = 0;
  inert = 1;
  o2 = 0;
  constructor(
    public v: number,
    private readonly width: number,
    private readonly height: number,
    p = ATM,
    t = ROOM,
  ) {
    this.reset(p, t, 0, 1, 0);
  }
  reset(p: number, t: number, fuel: number, inert: number, o2: number): void {
    this.n = (p * this.v) / (R * t);
    this.e = t * 0.5 * DOF * this.n * R;
    this.fuel = fuel;
    this.inert = inert;
    this.o2 = o2;
    this.mx = 0;
    this.my = 0;
  }
  get mass(): number {
    return AIR * this.n;
  }
  get pressure(): number {
    return this.v ? this.e / (0.5 * DOF * this.v) : 0;
  }
  get temperature(): number {
    return this.n ? this.e / (0.5 * DOF * this.n * R) : 0;
  }
  /** The speed of sound in it, squared. */
  get c2(): number {
    return this.n && this.e ? (this.pressure * HCR * this.v) / (AIR * this.n) : 0;
  }
  bulk(): number {
    const m = this.mass;
    return m ? (0.5 * (this.mx * this.mx + this.my * this.my)) / m : 0;
  }
  setVolume(v: number): void {
    const dv = v - this.v;
    const p = this.pressure;
    this.v = v;
    this.e -= dv * p;
  }
  dynamic(dx: number, dy: number): number {
    if (!this.n || !this.e) return 0;
    const speed = (dx * this.mx + dy * this.my) / this.mass;
    if (speed <= 0) return 0;
    const x = 1 + ((HCR - 1) / 2) * ((speed * speed) / this.c2);
    const x3 = x * x * x;
    return this.pressure * (Math.sqrt(x3 * x3 * x) - 1);
  }
  lose(dn: number, perMol: number): void {
    this.e -= perMol * dn;
    this.n = Math.max(0, this.n - dn);
  }
  gain(dn: number, perMol: number, fuel: number, inert: number, o2: number): void {
    const next = this.n + dn;
    this.e += dn * perMol;
    if (next) {
      this.fuel = (this.fuel * this.n + dn * fuel) / next;
      this.inert = (this.inert * this.n + dn * inert) / next;
      this.o2 = (this.o2 * this.n + dn * o2) / next;
    }
    this.n = next;
  }
  /** Nothing moves faster than its own sound. */
  settle(): void {
    const m = this.mass;
    if (!m) return;
    const v2 = (this.mx * this.mx + this.my * this.my) / (m * m);
    const c2 = this.c2;
    if (c2 >= v2 || v2 === 0) return;
    const k = Math.sqrt(c2 / v2);
    this.mx *= k;
    this.my *= k;
    this.e = Math.max(0, this.e + 0.5 * m * (v2 - c2));
  }
  /** Moving gas slows against the ends it runs into (along its length: the model's x). */
  slow(dt: number, beta: number): void {
    if (!this.n) return;
    const depth = this.v / (this.width * this.height);
    const end = this.height * depth;
    const side = this.width * depth;
    const dx = (this.dynamic(1, 0) - this.dynamic(-1, 0)) * end;
    const dy = (this.dynamic(0, 1) - this.dynamic(0, -1)) * side;
    const before = this.bulk();
    this.mx -= dx * dt * beta;
    this.my -= dy * dt * beta;
    this.e = Math.max(0, this.e - (this.bulk() - before));
  }
  react(n: number, fuel: number, o2: number): number {
    const fuelHere = this.fuel * this.n;
    const o2Here = this.o2 * this.n;
    const inertHere = this.inert * this.n;
    const burnt = Math.min(fuelHere, fuel * n, (2 / 25) * o2 * n);
    const used = Math.min(o2Here, o2 * n, (25 / 2) * fuel * n);
    const made = (34 / 27) * (burnt + used);
    this.n += made - burnt - used;
    if (this.n) {
      this.fuel = (fuelHere - burnt) / this.n;
      this.o2 = (o2Here - used) / this.n;
      this.inert = (inertHere + made) / this.n;
    }
    return burnt;
  }
}

function flowRate(k: number, p0: number, p1: number, t: number): number {
  if (!k) return 0;
  const ratio = p1 / p0;
  if (ratio <= CHOKED) return (k * p0 * CHOKED_FLOW) / Math.sqrt(R * t);
  const s = Math.pow(ratio, 1 / HCR);
  return k * p0 * Math.sqrt(Math.max(0, ((2 * HCR) / (HCR - 1)) * s * (s - ratio)) / (R * t));
}

/** Gas from one to the other, whichever way the pressure sends it; positive from `a` to `b`. */
function flow(a: Gas, b: Gas, k: number, areaA: number, areaB: number, dirX: number, dirY: number, dt: number): number {
  const pa = a.pressure + a.dynamic(dirX, dirY);
  const pb = b.pressure + b.dynamic(-dirX, -dirY);
  const ahead = pa > pb;
  const source = ahead ? a : b;
  const sink = ahead ? b : a;
  const dx = ahead ? dirX : -dirX;
  const dy = ahead ? dirY : -dirY;
  const moved = clamp(dt * flowRate(k, ahead ? pa : pb, ahead ? pb : pa, source.temperature), 0, 0.9 * source.n);
  if (!moved) return 0;
  const part = moved / source.n;
  const partVolume = part * source.v;
  const partMass = part * source.mass;
  const bulk0 = source.bulk() + sink.bulk();
  const perMol = source.e / source.n;
  sink.gain(moved, perMol, source.fuel, source.inert, source.o2);
  source.lose(moved, perMol);
  const px = source.mx * part;
  const py = source.my * part;
  source.mx -= px;
  source.my -= py;
  sink.mx += px;
  sink.my += py;
  sink.e -= source.bulk() + sink.bulk() - bulk0;
  // What the moving part pushes along at each end.
  const push = (g: Gas, area: number) => {
    if (!area || !g.n) return;
    const before = g.bulk();
    const speed = clamp(partVolume / area / dt, 0, Math.sqrt(g.c2));
    g.mx += speed * dx * partMass;
    g.my += speed * dy * partMass;
    g.e = Math.max(0, g.e - (g.bulk() - before));
  };
  push(sink, ahead ? areaB : areaA);
  push(source, ahead ? areaA : areaB);
  return ahead ? moved : -moved;
}

/** Straight lines between samples, level past the ends. */
function curve(points: readonly (readonly [number, number])[]): (x: number) => number {
  return (x) => {
    if (x <= points[0]![0]) return points[0]![1];
    for (let i = 1; i < points.length; i++) {
      const [x1, y1] = points[i]!;
      if (x > x1) continue;
      const [x0, y0] = points[i - 1]!;
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
    return points[points.length - 1]![1];
  };
}

const INTAKE_FLOW = curve([[0, 0], [50, 1], [100, 103], [150, 156], [200, 214], [250, 249], [300, 268], [350, 280], [450, 281]]); // prettier-ignore
const EXHAUST_FLOW = curve([[0, 0], [50, 1], [100, 72], [150, 113], [200, 160], [250, 196], [300, 222], [350, 235], [400, 245], [450, 246]]); // prettier-ignore
const FLAME = curve([[0, 3], [5, 7.5], [10, 17.5], [15, 30], [45, 90]]); // prettier-ignore

/** What the model needs to know of an engine. Lengths in metres, volumes in m³, angles in degrees. */
export interface SimEngine {
  bore: number;
  stroke: number;
  compression: number;
  /** One per cylinder: when in the 720° cycle it fires, which exhaust it goes into, and the length of its own pipe. */
  cylinders: { fires: number; pipe: number; header: number }[];
  /** Each exhaust's length. */
  pipes: number[];
  /** Cam: degrees open (at 50 thou lift), lift in thou, and the angle between the lobes. */
  duration: number;
  lift: number;
  separation: number;
  /** How well the ports flow, next to a stock two-valve V8 head. */
  ports: number;
  /** Throttle and exhaust: next to a stock 5.7 litre V8's. */
  breathing: number;
  outlet: number;
  /** Boost over the atmosphere's pressure at full throttle (0 = none). */
  boost: number;
  /** Diesels take all the air there is, and burn as it's injected. */
  diesel: boolean;
  /** Revs (per minute) and how far ahead of the top the spark is there. */
  redline: number;
  seed: number;
}

export interface Pulses {
  /** Per exhaust: what its pipe hears, at the audio rate, starting on a cycle. */
  exhaust: Float32Array[];
  /** What the intake hears. */
  intake: Float32Array;
  /** Samples in the loop, a whole number of cycles; the arrays are this plus `lead`. */
  loop: number;
  /** Samples before the loop, for the filters and the join. */
  lead: number;
  /** Mean pressure on the pistons over the loop (Pa): what it makes, as a check on the model. */
  imep: number;
}

/** Runs the engine at steady revs. `load` is 1 at full throttle, 0 with it shut. */
export function simulate(engine: SimEngine, rpm: number, load: number, seconds: number): Pulses {
  const random = randomFrom(engine.seed * 7919 + Math.round(rpm) * 2 + (load > 0.5 ? 1 : 0));
  const cycle = 120 / rpm;
  const cycles = Math.max(8, Math.round(seconds / cycle));
  const loop = Math.round(cycles * cycle * SOUND_RATE);
  // Turned so a whole number of cycles is a whole number of samples: the loop has no seam in its pitch.
  const leadCycles = Math.max(6, Math.ceil(0.35 / cycle));
  const lead = Math.round((leadCycles * loop) / cycles);
  const warm = Math.max(12, Math.ceil(0.4 / cycle));
  const total = lead + loop;
  const omega = (cycles * 4 * PI) / (loop / SOUND_RATE);

  const area = (PI / 4) * engine.bore ** 2;
  const r = engine.stroke / 2;
  const rod = engine.stroke * 1.74;
  const clearance = (area * engine.stroke) / (engine.compression - 1);
  const size = (engine.bore / 0.096) ** 2; // ports grow with the bore
  const litres = area * engine.stroke * 1000 * engine.cylinders.length;
  const inArea = (2.2 * INCH) ** 2 * size;
  const exArea = (1.75 * INCH) ** 2 * size;
  const runner = 12 * INCH;
  const inVolume = 149.6e-6 * size + inArea * runner;
  const plenum = new Gas(1.325e-3 * Math.max(0.15, litres / 5.3), Math.sqrt(20e-4), 0.66);
  const collector = 20e-4 * Math.max(0.3, (litres / 5.3) * 0.5 + 0.5);
  const pipes = engine.pipes.map((l) => new Gas(collector * l, l, Math.sqrt(collector)));
  const outside = new Gas(1000, 10, 10);
  const inlet = new Gas(1000, 100, 100);
  const boosted = ATM * (1 + engine.boost * load);

  const kIn = kCarb(700 * engine.breathing);
  // A shut throttle still lets an idle through; a diesel has none.
  const plate = engine.diesel ? 1 : load >= 0.5 ? 1 : 0.0063 + 0.012 * (1 - clamp(rpm / 3000));
  const kRunner = kCarb(100 * size);
  const kPrimary = kCarb(500 * size);
  const kOut = kCarb(1000 * engine.outlet);
  const afr = 12.5;
  const air = (0.8 * afr * 4) / (1 + 0.8 * afr * 4);
  // A shut diesel injects next to nothing; a petrol engine's mixture stays right.
  const rich = engine.diesel ? (load >= 0.5 ? 0.75 : 0.12) : 1;
  const mixFuel = (1 - air) * rich;
  const mixAir = 1 - mixFuel;

  // The lobe's lift against the cam's angle from its centre.
  const gamma = 1.1;
  const half = ((engine.duration / 4) * PI) / 180;
  const k = Math.acos(Math.pow(100 / engine.lift, 1 / gamma) - 1) / half;
  const lobe = (angle: number) => {
    let x = angle % (4 * PI);
    if (x >= 2 * PI) x -= 4 * PI;
    if (x < -2 * PI) x += 4 * PI;
    x /= 2;
    return Math.abs(x) >= PI / k ? 0 : engine.lift * Math.pow(0.5 + 0.5 * Math.cos(k * x), gamma);
  };
  const inCentre = 2 * PI + (engine.separation * PI) / 180;
  const exCentre = 2 * PI - (engine.separation * PI) / 180;
  const top = engine.redline;
  const advance = ((engine.diesel ? 8 : clamp(12 + (28 * (rpm - 1000)) / Math.max(1500, top * 0.6 - 1000), 10, 40)) * PI) / 180;

  const cylinders = engine.cylinders.map((c) => {
    const exVolume = 50e-6 * size + exArea * (29 * INCH + c.header);
    return {
      phase: 4 * PI - (c.fires * PI) / 180,
      pipe: c.pipe,
      gas: new Gas(clearance + area * r, Math.sqrt(area), engine.stroke),
      in: new Gas(inVolume, inVolume / inArea, Math.sqrt(inArea)),
      ex: new Gas(exVolume, exVolume / exArea, Math.sqrt(exArea)),
      last: -1,
      lit: false,
      x: 0,
      y: 0,
      lastV: 0,
      speed: 0,
      efficiency: 0,
      fuel: 0,
      o2: 0,
      peak: ATM,
      peakNow: ATM,
      delay: Math.round(((c.header + engine.pipes[c.pipe]!) / 343) * STEP_RATE),
      sound: 1 / (c.header + engine.pipes[c.pipe]!) ** 2,
    };
  });
  const meanSpeed = (2 * engine.stroke * rpm) / 60;
  const turbulence = meanSpeed * 0.5;

  const steps = Math.ceil(((total / SOUND_RATE) + warm * cycle) * STEP_RATE) + 2;
  const from = Math.round(warm * cycle * STEP_RATE);
  const heard = engine.pipes.map(() => new Float64Array(steps + 1));
  const breath = new Float64Array(steps + 1);
  const dt = 1 / STEP_RATE;
  const fdt = dt / FLUID_STEPS;
  let work = 0;

  const volumeAt = (theta: number) => {
    const s = r * Math.cos(theta) + Math.sqrt(rod * rod - (r * Math.sin(theta)) ** 2);
    return clearance + area * (r + rod - s);
  };

  for (let step = 0; step < steps; step++) {
    const turned = (step - from) * dt * omega;
    for (const c of cylinders) {
      let theta = (turned + c.phase) % (4 * PI);
      if (theta < 0) theta += 4 * PI;
      const v = volumeAt(theta);
      if (step >= from) work += (c.gas.pressure - ATM) * (v - c.gas.v);
      c.gas.setVolume(v);
      const p = c.gas.pressure;
      if (p > c.peakNow) c.peakNow = p;
      const spark = 4 * PI - advance;
      if (c.last >= 0 && c.last < spark && theta >= spark) {
        c.peak = c.peakNow;
        c.peakNow = ATM;
        ignite(c);
      } else if (c.last > theta && c.last < spark) ignite(c);
      c.last = theta;
    }
    for (let sub = 0; sub < FLUID_STEPS; sub++) {
      for (const pipe of pipes) {
        outside.reset(ATM, ROOM, 0, 1, 0);
        flow(pipe, outside, kOut, collector, 10, 1, 0, fdt);
        pipe.settle();
        pipe.slow(fdt, 1);
      }
      inlet.reset(boosted, ROOM, mixFuel, mixAir * 0.75, mixAir * 0.25);
      flow(inlet, plenum, plate * kIn, 10, 20e-4, 0, -1, fdt);
      plenum.settle();
      plenum.slow(fdt, 0.5);
      for (const c of cylinders) {
        const theta = c.last;
        const height = c.gas.v / area;
        c.gas.e += (363.15 - c.gas.temperature) * (height * PI * engine.bore + area * 2) * 100 * fdt;
        flow(plenum, c.in, kRunner, 20e-4, inArea, 1, 0, fdt);
        c.in.settle();
        const inLift = lobe(theta - inCentre);
        const exLift = lobe(theta - exCentre);
        const drawn = inLift ? flow(c.in, c.gas, kPort(INTAKE_FLOW(inLift) * engine.ports * size), inArea, area, 1, 0, fdt) : 0;
        c.in.settle();
        c.gas.settle();
        if (exLift) flow(c.gas, c.ex, kPort(EXHAUST_FLOW(exLift) * engine.ports * size), area, exArea, 1, 0, fdt);
        c.gas.settle();
        c.ex.settle();
        flow(c.ex, pipes[c.pipe]!, kPrimary, exArea, collector, 1, 0, fdt);
        c.in.slow(fdt, 0.5);
        c.gas.slow(fdt, 0.5);
        c.ex.slow(fdt, 1);
        if (Math.abs(drawn) > 1e-9) c.lit = false;
        if (c.lit) burn(c, fdt);
      }
    }
    let suck = 0;
    for (const c of cylinders) {
      const pulse = c.ex.pressure - ATM + 0.1 * (c.ex.dynamic(1, 0) + c.ex.dynamic(-1, 0));
      const at = step + c.delay;
      const line = heard[c.pipe]!;
      if (at <= steps) line[at]! += (4 * 1600 * pulse * c.sound) / cylinders.length;
      suck += c.in.pressure - plenum.pressure;
    }
    breath[step] = (suck / cylinders.length) * 1600;
  }

  function ignite(c: (typeof cylinders)[number]): void {
    if (c.lit || !c.gas.fuel) return;
    const mix = c.gas.o2 / c.gas.fuel;
    const ratio = mix / afr;
    if (!engine.diesel && (ratio < 0.5 || ratio > 1.9)) return;
    const dilution = c.gas.inert / (c.gas.o2 / 0.7) - 1;
    const steady = clamp(turbulence / 2) * clamp(1 - dilution / 50);
    c.efficiency = (1 - steady) * 0.6 * (0.5 + 0.5 * random()) + steady;
    // Cycle to cycle no two burns are the same.
    c.efficiency *= 1 - 0.08 * random();
    const er = clamp(ratio, 0.6, 1.8);
    const laminar = Math.max(0.05, (0.305 - 0.549 * (er - 1.21) ** 2) * Math.pow(c.gas.temperature / 298, 2.4 - 0.271 * Math.pow(er, 3.51)) * Math.pow(c.gas.pressure / ATM, -0.357 + 0.14 * Math.pow(er, 2.77)));
    c.speed = FLAME(turbulence / laminar) * laminar * (engine.diesel ? 1.6 : 1);
    c.fuel = c.gas.fuel;
    c.o2 = c.gas.o2;
    c.lit = true;
    c.x = 0;
    c.y = 0;
    c.lastV = c.gas.v;
  }

  function burn(c: (typeof cylinders)[number], t: number): void {
    const v = c.gas.v;
    const reachX = engine.bore / 2;
    const reachY = v / area;
    const y0 = (c.y * v) / c.lastV;
    const x1 = Math.min(c.x + t * c.speed, reachX);
    const y1 = Math.min(y0 + t * c.speed, reachY);
    if (c.x < x1 || y0 < y1) {
      const lit = PI * (x1 * x1 * y1 - c.x * c.x * y0);
      const burnt = c.gas.react((lit / v) * c.gas.n * c.efficiency, c.fuel, c.o2);
      c.gas.e += burnt * 0.1 * 32e6;
    } else c.lit = false;
    c.x = x1;
    c.y = y1;
    c.lastV = v;
  }

  // From the model's rate to the audio's.
  const lowpass = (line: Float64Array): Float32Array => {
    const out = new Float32Array(total);
    const filter = butterworth(1900);
    const run = 2000;
    for (let i = -run; i < total; i++) {
      const x = clamp(from + (i / SOUND_RATE) * STEP_RATE, 0, steps - 1);
      const j = Math.floor(x);
      const y = filter(line[j]! + (line[Math.min(j + 1, steps)]! - line[j]!) * (x - j));
      if (i >= 0) out[i] = y;
    }
    return out;
  };
  return { exhaust: heard.map(lowpass), intake: lowpass(breath), loop, lead, imep: work / ((steps - from) * dt * (rpm / 120)) / (area * engine.stroke * cylinders.length) };
}

/** Fourth order low-pass. */
function butterworth(cutoff: number): (x: number) => number {
  const f = Math.tan((PI * cutoff) / SOUND_RATE);
  const m = -2 * Math.cos((5 * PI) / 8);
  const n = -2 * Math.cos((7 * PI) / 8);
  const f2 = f * f;
  const f3 = f2 * f;
  const f4 = f2 * f2;
  const a0 = 1 + (m + n) * f + (2 + n * m) * f2 + (m + n) * f3 + f4;
  const a1 = (-4 - 2 * (n + m) * f + 2 * (m + n) * f3 + 4 * f4) / a0;
  const a2 = (6 - 2 * (2 + m * n) * f2 + 6 * f4) / a0;
  const a3 = (-4 + 2 * (m + n) * f - 2 * (m + n) * f3 + 4 * f4) / a0;
  const a4 = (1 - (n + m) * f + (2 + m * n) * f2 - (m + n) * f3 + f4) / a0;
  const g = f4 / a0;
  let x1 = 0, x2 = 0, x3 = 0, x4 = 0, y1 = 0, y2 = 0, y3 = 0, y4 = 0; // prettier-ignore
  return (x) => {
    const y = g * (x + 4 * x1 + 6 * x2 + 4 * x3 + x4) - a1 * y1 - a2 * y2 - a3 * y3 - a4 * y4;
    x4 = x3; x3 = x2; x2 = x1; x1 = x; // prettier-ignore
    y4 = y3; y3 = y2; y2 = y1; y1 = y; // prettier-ignore
    return y;
  };
}

export interface Voice {
  /** Each exhaust is heard through this: a short recording of a real one answering a click. Empty: as it is. */
  room: Float32Array;
  /** 0 to 1: the hiss of gas in the pipes. */
  hiss: number;
  /** 0 to 1: how uneven the pipes make it. */
  jitter: number;
  /** How much of the sharp edge of each pulse comes through. */
  edge: number;
}

/** What the pipes hear, as a recording that loops: -1 to 1, its peak not yet evened out. */
export function synthesize(lines: readonly Float32Array[], loop: number, lead: number, voice: Voice, seed = 1): Float32Array {
  const random = randomFrom(seed);
  const total = lead + loop;
  const sum = new Float32Array(total);
  for (const line of lines) {
    const dry = new Float32Array(total);
    const noiseFilter = butterworth(2000);
    const wander = butterworth(10_000);
    const history = new Float32Array(10);
    const dc = 1 / SOUND_RATE / (1 / (10 * 2 * PI) + 1 / SOUND_RATE);
    let at = 0;
    let level = line[0]!;
    let last = line[0]!;
    history.fill(line[0]!);
    for (let i = 0; i < total; i++) {
      history[at] = line[i]!;
      at = (at + 1) % 10;
      const s = clamp(wander(random() * 9 * voice.jitter), 0, 9);
      const j = Math.floor(s);
      const heard = history[(j + at) % 10]! * (1 - (s - j)) + history[(Math.min(j + 1, 9) + at) % 10]! * (s - j);
      level += dc * (heard - level);
      const hiss = noiseFilter(2 * random() - 1);
      dry[i] = (heard - last) * SOUND_RATE * voice.edge + (heard - level) * (voice.hiss * hiss + 1 - voice.hiss) * (1 - voice.edge);
      last = heard;
    }
    const wet = voice.room.length ? convolve(dry, voice.room) : dry;
    for (let i = 0; i < total; i++) sum[i]! += wet[i]!;
  }
  // The end runs into the start: what leads up to the loop fades in over its last moments.
  const out = sum.slice(lead, lead + loop);
  const join = Math.min(Math.round(0.06 * SOUND_RATE), lead, loop >> 1);
  for (let i = 0; i < join; i++) {
    const t = (i + 1) / (join + 1);
    out[loop - join + i] = out[loop - join + i]! * Math.cos((t * PI) / 2) ** 2 + sum[lead - join + i]! * Math.sin((t * PI) / 2) ** 2;
  }
  return out;
}

/** One line heard through another, the fast way (overlap and add). */
export function convolve(line: Float32Array, room: Float32Array): Float32Array {
  let size = 2;
  while (size < room.length * 4) size *= 2;
  const hop = size - room.length + 1;
  const kr = new Float64Array(size);
  const ki = new Float64Array(size);
  kr.set(room);
  fft(kr, ki, false);
  const out = new Float32Array(line.length);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  for (let at = 0; at < line.length; at += hop) {
    re.fill(0);
    im.fill(0);
    re.set(line.subarray(at, Math.min(at + hop, line.length)));
    fft(re, im, false);
    for (let i = 0; i < size; i++) {
      const a = re[i]! * kr[i]! - im[i]! * ki[i]!;
      im[i] = re[i]! * ki[i]! + im[i]! * kr[i]!;
      re[i] = a;
    }
    fft(re, im, true);
    for (let i = 0; i < size && at + i < line.length; i++) out[at + i]! += re[i]!;
  }
  return out;
}

export function fft(re: Float64Array, im: Float64Array, back: boolean): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = ((back ? 2 : -2) * PI) / len;
    const half = len >> 1;
    const cos = new Float64Array(half);
    const sin = new Float64Array(half);
    for (let i = 0; i < half; i++) {
      cos[i] = Math.cos(angle * i);
      sin[i] = Math.sin(angle * i);
    }
    for (let i = 0; i < n; i += len)
      for (let j = 0; j < half; j++) {
        const a = i + j;
        const b = a + half;
        const x = re[b]! * cos[j]! - im[b]! * sin[j]!;
        const y = re[b]! * sin[j]! + im[b]! * cos[j]!;
        re[b] = re[a]! - x;
        im[b] = im[a]! - y;
        re[a]! += x;
        im[a]! += y;
      }
  }
  if (back)
    for (let i = 0; i < n; i++) {
      re[i]! /= n;
      im[i]! /= n;
    }
}

/** A recording as a .wav file: one channel, 16 bits, its loop marked. */
export function wavFile(samples: Float32Array): Uint8Array {
  const smpl = 8 + 36 + 24;
  const out = new DataView(new ArrayBuffer(44 + samples.length * 2 + smpl));
  const text = (at: number, t: string) => [...t].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  out.setUint32(4, out.byteLength - 8, true);
  text(8, 'WAVEfmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 1, true);
  out.setUint32(24, SOUND_RATE, true);
  out.setUint32(28, SOUND_RATE * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  text(36, 'data');
  out.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => out.setInt16(44 + i * 2, Math.round(clamp(s, -1, 1) * 32767), true));
  const at = 44 + samples.length * 2;
  text(at, 'smpl');
  out.setUint32(at + 4, 60, true);
  out.setUint32(at + 16, Math.round(1e9 / SOUND_RATE), true);
  out.setUint32(at + 20, 60, true);
  out.setUint32(at + 36, 1, true);
  out.setUint32(at + 56, samples.length - 1, true);
  return new Uint8Array(out.buffer);
}

/** The samples of a 16-bit .wav file's first channel. */
export function readWav(bytes: Uint8Array): Float32Array {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let channels = 1;
  for (let at = 12; at + 8 <= v.byteLength; ) {
    const id = String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
    const size = v.getUint32(at + 4, true);
    if (id === 'fmt ') channels = v.getUint16(at + 10, true);
    if (id === 'data') {
      const n = Math.floor(Math.min(size, v.byteLength - at - 8) / 2 / channels);
      return Float32Array.from({ length: n }, (_, i) => v.getInt16(at + 8 + i * 2 * channels, true) / 32768);
    }
    at += 8 + size + (size & 1);
  }
  return new Float32Array();
}
