import { isJbeamObject, type JbeamObject, type JbeamValue } from '../jbeam/parse';
import type { PowertrainEdits } from '../project/schema';
import { effectiveTorque, torqueTable } from './edits';

/**
 * What an engine puts out at its crank, the way the game works it out for its menus and gauges: the
 * torque curve with what the intake and exhaust add or take, times the boost, less friction. The curve
 * alone says 181 hp for the 200BX's 2.0, which the game calls 145.
 */

const RPM_TO_AV = Math.PI / 30;
const PSI = 6894.757;

type Curve = readonly (readonly [number, number])[];

function at(curve: Curve, x: number, beyond: 'hold' | 'zero' = 'hold'): number {
  const last = curve.at(-1);
  if (!last) return 0;
  if (x >= last[0]) return beyond === 'zero' && x > last[0] ? 0 : last[1];
  if (x <= curve[0]![0]) return curve[0]![1];
  const i = curve.findIndex((p) => p[0] > x);
  const [a, b] = [curve[i - 1]!, curve[i]!];
  return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
}

/** A part further down saying "$*0.8" or "$+10" changes what the ones above it said; anything else takes its place. */
function merged(had: JbeamValue | undefined, v: JbeamValue): JbeamValue {
  const m = typeof v === 'string' ? /^\$([*+<>])(-?[\d.]+)$/.exec(v) : null;
  if (!m) return v;
  const n = Number(m[2]);
  if (typeof had !== 'number') return m[1] === '*' ? (had ?? v) : n;
  return m[1] === '*' ? had * n : m[1] === '+' ? had + n : m[1] === '<' ? Math.min(had, n) : Math.max(had, n);
}

function section(parts: Readonly<Record<string, JbeamObject>>, root: string, name: string, edits: PowertrainEdits): JbeamObject | null {
  const names = [...new Set([root, ...Object.keys(parts)])];
  let out: JbeamObject | null = null;
  for (const n of names) {
    const s = parts[n]?.[name];
    if (!isJbeamObject(s)) continue;
    out ??= {};
    for (const [k, v] of Object.entries(s)) out[k] = merged(out[k], edits.fields[`${n}/${name}/${k}`] ?? v);
  }
  return out;
}

const num = (v: JbeamValue | undefined, fallback: number): number => (typeof v === 'number' ? v : fallback);
/** The last of a per-gear list, the one the game reckons with. */
const last = (v: JbeamValue | undefined): number | null => (typeof v === 'number' ? v : Array.isArray(v) ? (v.filter((x): x is number => typeof x === 'number').at(-1) ?? null) : null);
const rows = (v: JbeamValue | undefined, col: number): Curve =>
  Array.isArray(v) ? v.flatMap((r) => (Array.isArray(r) && typeof r[0] === 'number' && typeof r[col] === 'number' ? [[r[0], r[col]] as [number, number]] : [])) : [];

function boost(parts: Readonly<Record<string, JbeamObject>>, root: string, edits: PowertrainEdits, maxRPM: number): (rpm: number) => number {
  const engine = section(parts, root, 'mainEngine', edits) ?? {};
  const named = (key: string) => (typeof engine[key] === 'string' ? section(parts, root, engine[key], edits) : null);
  const turbo = named('turbocharger');
  const blower = named('supercharger');
  const turboAt = (rpm: number): number => {
    const pressure = rows(turbo?.pressurePSI, 1);
    if (!turbo || !pressure.length) return 1;
    const start = last(turbo.wastegateStart) ?? 0;
    const gate = start + ((last(turbo.wastegateLimit) ?? start + 0.01) - start) * 0.5;
    const drive = 0.9 * (rpm / maxRPM) * Math.min(1, at(rows(turbo.engineDef, 2), rpm)) * num(turbo.maxExhaustPower, 1) - num(turbo.frictionCoef, 0.01);
    const spin = Math.sqrt(Math.max(drive, 0) / num(turbo.backPressureCoef, 0.0005)) / RPM_TO_AV;
    return 1 + 0.0000087 * Math.min(at(pressure, Math.min(spin, pressure.at(-1)![0])), gate) * PSI * at(rows(turbo.engineDef, 1), rpm);
  };
  const blowerAt = (rpm: number): number => {
    if (!blower) return 1;
    const spin = rpm * num(blower.gearRatio, 1);
    return 1 + 0.0000087 * num(blower.pressurePSIPer1kRPM, 0) * 0.001 * spin * PSI - num(blower.crankLossPer1kRPM, 5) * 0.000001 * spin;
  };
  return (rpm) => turboAt(rpm) * blowerAt(rpm);
}

/** Torque (Nm) and power (kW) at their best, up to the rev limit; null without a curve. */
export function engineOutput(parts: Readonly<Record<string, JbeamObject>>, root: string, edits: PowertrainEdits): { torque: { nm: number; rpm: number }; power: { kw: number; rpm: number } } | null {
  const curve = effectiveTorque(parts, root, edits);
  const engine = section(parts, root, 'mainEngine', edits);
  if (curve.length < 2 || !engine) return null;
  const maxRPM = num(engine.maxRPM, curve.at(-1)![0]);
  const [mult, intake, exhaust] = [torqueTable(engine.torqueModMult), torqueTable(engine.torqueModIntake), torqueTable(engine.torqueModExhaust)];
  const boosted = boost(parts, root, edits, maxRPM);
  let torque = { nm: 0, rpm: 0 };
  let power = { kw: 0, rpm: 0 };
  for (let rpm = 100; rpm <= maxRPM; rpm += 50) {
    const av = rpm * RPM_TO_AV;
    const raw = at(curve, rpm, 'zero') * (mult.length ? at(mult, rpm) : 1) + at(intake, rpm) + at(exhaust, rpm);
    const nm = raw * boosted(rpm) - num(engine.friction, 0) - num(engine.dynamicFriction, 0) * av;
    if (nm > torque.nm) torque = { nm, rpm };
    if ((nm * av) / 1000 > power.kw) power = { kw: (nm * av) / 1000, rpm };
  }
  return torque.nm > 0 ? { torque, power } : null;
}
