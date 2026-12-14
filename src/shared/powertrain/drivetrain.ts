import { isJbeamObject, type JbeamObject, type JbeamValue } from '../jbeam/parse';
import { definedNodes, variableDefaults } from '../suspension/transplant';
import { wheelNames } from '../suspension/wheels';

/**
 * Drive shafts (fork): joins the gearbox to the fitted axles' differentials.
 *
 * Each game part set brings its own `powertrain` rows ([type, name,
 * inputName, inputIndex, options?]). An axle cut from one car expects its
 * differential to be fed by a device of that car ("driveshaft",
 * "transfercase"…) that isn't here when the gearbox comes from another car,
 * so the car wouldn't drive. This works out, by device name, which axles are
 * driven and adds what's missing in a part of our own: a shaft from the
 * gearbox to one driven axle, or a centre differential splitting torque
 * front and rear (and between tandem axles). Axles left undriven lose their
 * powertrain rows, so their wheels roll freely.
 *
 * An axle that has to drive but has no differential (the rear suspension of a
 * front-drive car behind a rear-drive gearbox) is given one, with a half-shaft
 * to each of its wheels: the car drives, in place of an export stopped for a
 * part the suspension never had.
 */

export const DRIVE_LAYOUTS = [
  { value: 'auto', label: 'As the axles were (auto)' },
  { value: 'rwd', label: 'Rear-wheel drive' },
  { value: 'fwd', label: 'Front-wheel drive' },
  { value: 'awd', label: 'All-wheel drive' },
] as const;
export type DriveLayout = (typeof DRIVE_LAYOUTS)[number]['value'];

export const CENTRE_DIFFS = [
  { value: 'viscous', label: 'Viscous (road AWD)' },
  { value: 'lsd', label: 'Limited slip' },
  { value: 'open', label: 'Open' },
  { value: 'locked', label: 'Locked (4x4)' },
] as const;
export type CentreDiff = (typeof CENTRE_DIFFS)[number]['value'];

export interface DrivetrainSettings {
  layout: DriveLayout;
  /** Share of torque to the front axles with all-wheel drive (0–1). */
  frontShare: number;
  centre: CentreDiff;
  /** For a differential added to an axle that had none: its final drive (absent: the gearbox's own car's, or DEFAULT_FINAL_DRIVE). */
  finalDrive?: number;
  /** And its kind (absent: open). */
  axleDiff?: CentreDiff;
}

export const DEFAULT_DRIVETRAIN: DrivetrainSettings = { layout: 'auto', frontShare: 0.4, centre: 'viscous' };

export interface PtRow {
  part: string;
  type: string;
  name: string;
  input: string;
  index: number;
  /** The row's own settings, when it has any. */
  options?: JbeamObject;
}

/**
 * The set's wheel and powertrain device names that another axle already uses, given a suffix
 * (RL → RL_R2, differential_R → differential_R_R2), wherever the parts name them: the game builds
 * each wheel and device once, so a truck can't carry the same rear axle twice as it comes.
 */
export function renameClashingNames(parts: Readonly<Record<string, JbeamObject>>, used: ReadonlySet<string>, suffix: string): { parts: Record<string, JbeamObject>; names: string[] } {
  const names = [...new Set([...wheelNames(parts), ...powertrainRows(parts).map((r) => r.name)])];
  const map = new Map(names.filter((n) => used.has(n)).map((n) => [n, `${n}_${suffix}`]));
  const renamed = names.map((n) => map.get(n) ?? n);
  if (!map.size) return { parts: { ...parts }, names: renamed };
  const rename = (v: JbeamValue): JbeamValue => (typeof v === 'string' ? (map.get(v) ?? v) : Array.isArray(v) ? v.map(rename) : isJbeamObject(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rename(x)])) : v);
  return { parts: Object.fromEntries(Object.entries(parts).map(([n, p]) => [n, rename(p) as JbeamObject])), names: renamed };
}

/** Each axle's parts with wheel and device names made unique against the axles before it (the UI's view of what the export does). */
export function uniqueAxleParts<T extends { parts: Readonly<Record<string, JbeamObject>> }>(axles: readonly T[], suffixOf: (i: number) => string): T[] {
  const used = new Set<string>();
  return axles.map((a, i) => {
    const r = renameClashingNames(a.parts, used, suffixOf(i));
    for (const n of r.names) used.add(n);
    return { ...a, parts: r.parts };
  });
}

/** The final drive a differential we add gets when the gearbox brought none to copy. */
export const DEFAULT_FINAL_DRIVE = 3.7;

/** Every powertrain row of a set of parts. */
export function powertrainRows(parts: Readonly<Record<string, JbeamObject>>): PtRow[] {
  const out: PtRow[] = [];
  // An input may be named by one of the set's own components (the Percheron's second rear axle: "$=$components.differentialR2Input").
  const components: JbeamObject = Object.fromEntries(Object.values(parts).flatMap((p) => (isJbeamObject(p.components) ? Object.entries(p.components) : [])));
  const named = (v: JbeamValue | undefined) => {
    const key = typeof v === 'string' ? /^\$=\s*\$components\.(\w+)\s*$/.exec(v)?.[1] : undefined;
    return key && typeof components[key] === 'string' ? components[key] : v;
  };
  for (const [part, body] of Object.entries(parts)) {
    const table = body.powertrain;
    if (!Array.isArray(table) || !Array.isArray(table[0])) continue;
    const header = table[0].map(String);
    const col = (n: string) => header.indexOf(n);
    const [t, n, i, x] = [col('type'), col('name'), col('inputName'), col('inputIndex')];
    if (t < 0 || n < 0 || i < 0) continue;
    for (const row of table.slice(1)) {
      if (!Array.isArray(row)) continue;
      const [type, name, input] = [row[t], row[n], named(row[i])];
      if (typeof type !== 'string' || typeof name !== 'string' || typeof input !== 'string') continue;
      const index = x >= 0 && typeof row[x] === 'number' ? row[x] : 1;
      const last = row[row.length - 1];
      out.push({ part, type, name, input, index, ...(isJbeamObject(last) ? { options: last } : {}) });
    }
  }
  return out;
}

/** The devices the car's own systems put in its driveline, for `planDrivetrain`. */
export function systemDevices(systems: readonly { id: string; off?: boolean | undefined; replaces?: unknown; sections: Readonly<Record<string, JbeamValue>> }[] | undefined): Record<string, JbeamObject> {
  return Object.fromEntries((systems ?? []).flatMap((s) => (!s.off && !s.replaces && Array.isArray(s.sections.powertrain) ? [[s.id, { powertrain: s.sections.powertrain }]] : [])));
}

export interface DriveAxle {
  /** Position in the project's axle list. */
  index: number;
  name: string;
  /** Along the car (BeamNG Y: − front). */
  y: number;
  parts: Readonly<Record<string, JbeamObject>>;
}

export interface AxlePlan {
  index: number;
  name: string;
  front: boolean;
  /** It has a differential (it was driven in its own car). */
  driveable: boolean;
  driven: boolean;
  /** It had no differential and is driven by one added for it. */
  given?: boolean;
  /** Its first devices and what feeds them now. */
  entries: { device: string; input: string; index: number }[];
  /** How it's fed after the plan, for display. */
  via: string;
}

export interface DrivetrainPlan {
  /** The gearbox's output device, or null without a gearbox. */
  source: string | null;
  axles: AxlePlan[];
  /** Rows of the part we add (header first), or null when nothing is needed. */
  rows: JbeamValue[][] | null;
  /** Axle index → device name → new input (name, index). */
  rewire: Map<number, Map<string, [string, number]>>;
  /** Axles whose powertrain rows are dropped (not driven). */
  drop: Set<number>;
  /** Devices of the gearbox set that go: its own car's driveline past what our axles take power from. */
  boxDrop: Set<string>;
  /** Differentials of the gearbox set left with one output in use: locked, so the power goes there. */
  boxLock: Set<string>;
  /** The way the power goes, device by device from the engine to the wheels, for showing. */
  path: PathStep[];
  /** The final drive of a differential added to an axle (null when none was added). */
  givenFinalDrive: number | null;
  problems: string[];
}

export interface PathStep {
  /** How far down the line it is (the engine is 0; both outputs of a differential are one deeper). */
  depth: number;
  label: string;
  /** Added by JBeam Forge to join the parts up (not one of the game's). */
  added: boolean;
}

const DEVICE_LABELS: Record<string, string> = {
  combustionEngine: 'Engine',
  electricMotor: 'Electric motor',
  frictionClutch: 'Clutch',
  torqueConverter: 'Torque converter',
  centrifugalClutch: 'Centrifugal clutch',
  viscousClutch: 'Viscous coupling',
  manualGearbox: 'Manual gearbox',
  sequentialGearbox: 'Sequential gearbox',
  automaticGearbox: 'Automatic gearbox',
  dctGearbox: 'Dual-clutch gearbox',
  cvtGearbox: 'CVT gearbox',
  electricMotorGearbox: 'Reduction gear',
  rangeBox: 'Range box',
  splitShaft: 'Split shaft',
  differential: 'Differential',
  shaft: 'Shaft',
};

/** The devices from the engine down, in the order the power reaches them. */
function powerPath(rows: readonly (PtRow & { added?: boolean })[]): PathStep[] {
  const out: PathStep[] = [];
  const seen = new Set<string>();
  const walk = (name: string, depth: number) => {
    for (const r of rows.filter((x) => x.input === name).sort((a, b) => a.index - b.index)) {
      if (seen.has(r.name)) continue;
      seen.add(r.name);
      // A torsion reactor only passes the twist on to the mounts: not a step of its own.
      if (r.type === 'torsionReactor') {
        walk(r.name, depth);
        continue;
      }
      const wheel = typeof r.options?.connectedWheel === 'string' ? r.options.connectedWheel : null;
      const ratio = typeof r.options?.gearRatio === 'number' && r.type === 'differential' && r.options.gearRatio !== 1 ? `, ${r.options.gearRatio}:1` : '';
      const kind = r.type === 'differential' ? ` (${Array.isArray(r.options?.diffType) ? r.options.diffType.filter((x): x is string => typeof x === 'string').join(' or ') : typeof r.options?.diffType === 'string' ? r.options.diffType : 'open'}${ratio})` : '';
      out.push({ depth, label: wheel ? `Half-shaft to wheel ${wheel}` : `${DEVICE_LABELS[r.type] ?? r.type}${kind}`, added: !!r.added });
      walk(r.name, depth + 1);
    }
  };
  for (const r of rows.filter((x) => x.type === 'combustionEngine' || x.type === 'electricMotor')) {
    if (seen.has(r.name)) continue;
    seen.add(r.name);
    out.push({ depth: 0, label: DEVICE_LABELS[r.type]!, added: false });
    walk(r.name, 1);
  }
  return out;
}

/** The gearbox's end device: the one nothing else in the gearbox set takes power from. */
/** Devices that turn power into something other than drive. */
const TAKE_OFF = /pump|compressor|generator|retarder/i;

function gearboxOutput(rows: readonly PtRow[]): string | null {
  const driving = rows.filter((r) => !TAKE_OFF.test(r.type));
  const inputs = new Set(driving.map((r) => r.input));
  const ends = driving.filter((r) => !inputs.has(r.name));
  const box = ends.find((r) => /gearbox/i.test(r.type)) ?? ends.find((r) => /gearbox/i.test(r.name)) ?? ends[ends.length - 1];
  return box?.name ?? null;
}

function diffOptions(type: CentreDiff, split: number): JbeamObject {
  const o: JbeamObject = { diffType: type, diffTorqueSplit: Math.round(split * 1000) / 1000, gearRatio: 1, friction: 1 };
  if (type === 'viscous') Object.assign(o, { viscousCoef: 25, viscousTorque: 1500 });
  if (type === 'lsd') Object.assign(o, { lsdPreload: 100, lsdLockCoef: 0.2, lsdRevLockCoef: 0.1 });
  return o;
}

/** Work out how the gearbox reaches each axle. */
export function planDrivetrain(input: { engine: Readonly<Record<string, JbeamObject>> | null; gearbox: Readonly<Record<string, JbeamObject>> | null; axles: readonly DriveAxle[]; /** What the car's own parts bring (systemDevices). */ body?: Readonly<Record<string, JbeamObject>> }, settings: DrivetrainSettings = DEFAULT_DRIVETRAIN): DrivetrainPlan {
  const problems: string[] = [];
  const engineRows = input.engine ? powertrainRows(input.engine) : [];
  const axleRows = input.axles.map((a) => powertrainRows(a.parts));
  // A gearbox set comes with its own car's driveline (transfer case, driveshaft, differential,
  // half-shafts). Where an axle has a device of the same name, the axle's is the one on the wheels.
  const allBoxRows = input.gearbox ? powertrainRows(input.gearbox) : [];
  const axleNames = new Set(axleRows.flat().map((r) => r.name));
  let boxRows = allBoxRows.filter((r) => !axleNames.has(r.name));
  const known = new Set([...engineRows, ...boxRows, ...axleRows.flat()].map((r) => r.name));
  // A drive shaft that is a part of the car's body (the Van's): used where it is, if something here turns it.
  const bodyRows: PtRow[] = [];
  for (let waiting = powertrainRows(input.body ?? {}).filter((r) => !known.has(r.name)); ; ) {
    const next = waiting.filter((r) => known.has(r.input) && !known.has(r.name));
    if (!next.length) break;
    for (const r of next) {
      known.add(r.name);
      bodyRows.push(r);
    }
    waiting = waiting.filter((r) => !next.includes(r));
  }
  const ys = input.axles.map((a) => a.y);
  const mid = ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : 0;

  const axles: AxlePlan[] = input.axles.map((a, i) => {
    const rows = axleRows[i]!;
    const own = new Set(rows.map((r) => r.name));
    const seen = new Set<string>();
    const entries = rows.filter((r) => !own.has(r.input) && !seen.has(r.name) && seen.add(r.name)).map((r) => ({ device: r.name, input: r.input, index: r.index }));
    const front = input.axles.length === 1 ? true : a.y <= mid;
    // Only an axle with its own differential can be driven: a suspension whose wheel shafts hang on a differential that
    // stayed behind (an empty slot, e.g. the ETK 800's front on a rear-drive car) just rolls.
    const driveable = entries.length > 0 && rows.some((r) => r.type === 'differential');
    return { index: a.index, name: a.name, front, driveable, driven: false, entries, via: '' };
  });

  // The same suspension on two axles: their devices share names, and the game would join them wrongly.
  const owner = new Map<string, number>();
  input.axles.forEach((a, i) => {
    for (const name of new Set(axleRows[i]!.map((r) => r.name))) {
      const other = owner.get(name);
      if (other !== undefined) problems.push(`${input.axles[other]!.name} and ${a.name} both have a device named ${name}: fit a different suspension on one of them.`);
      else owner.set(name, i);
    }
  });
  const driveable = axles.filter((a) => a.driveable);
  const want = (a: AxlePlan) => {
    if (!a.driveable) return false;
    if (settings.layout === 'rwd') return !a.front || input.axles.length === 1;
    if (settings.layout === 'fwd') return a.front;
    return true;
  };
  for (const a of axles) a.driven = want(a);
  // An axle with no differential of its own that the gearbox set's differential already turns (a
  // front-drive car's front suspension on its own transaxle) is driven as it is.
  const boxNames = new Set([...boxRows, ...bodyRows].map((r) => r.name));
  const boxFed = (a: AxlePlan) => !a.driveable && a.entries.length > 0 && a.entries.every((e) => boxNames.has(e.input));
  // The wheels each axle makes, by side: an axle with one each side can be given a differential.
  const pairs = input.axles.map((a) => {
    const names = wheelNames(a.parts);
    const left = names.filter((w) => /L\d*$/i.test(w));
    const right = names.filter((w) => /R\d*$/i.test(w));
    return left.length === 1 && right.length === 1 ? { L: left[0]!, R: right[0]! } : null;
  });
  const giveable = (a: AxlePlan, i: number) => !a.driveable && !boxFed(a) && pairs[i] !== null;
  const given = new Set<number>();
  if (input.gearbox && boxRows.length) {
    if (settings.layout === 'auto') {
      // Nothing drives: the rearmost axle that can take a differential gets one (rear-wheel drive, the usual case).
      if (!axles.some((a) => a.driveable || boxFed(a))) {
        const order = axles.map((a, i) => ({ a, i })).filter(({ a, i }) => giveable(a, i)).sort((x, y) => input.axles[y.i]!.y - input.axles[x.i]!.y);
        if (order[0]) given.add(order[0].a.index);
      }
    } else {
      axles.forEach((a, i) => {
        const wanted = settings.layout === 'awd' || (settings.layout === 'fwd' ? a.front : !a.front || input.axles.length === 1);
        if (wanted && giveable(a, i)) given.add(a.index);
      });
    }
  }
  for (const a of axles)
    if (given.has(a.index)) {
      a.driven = true;
      a.given = true;
    }
  const driven = axles.filter((a) => a.driven);
  if (settings.layout !== 'auto' && driveable.length && !driven.length) problems.push(settings.layout === 'fwd' ? 'The front axle has no differential: it can’t drive.' : settings.layout === 'rwd' ? 'The rear axle has no differential: it can’t drive.' : 'No axle can drive.');
  if (!driveable.length && !given.size && !axles.some(boxFed) && input.axles.length) problems.push('None of the fitted suspensions has a differential, so no wheel is driven. Fit a suspension from a driven axle.');

  const rewire = new Map<number, Map<string, [string, number]>>();
  // The differential a given axle's own wheel shafts were waiting for (when they all name one), or null.
  const awaited = (a: AxlePlan) => {
    const names = [...new Set(a.entries.filter((e) => !known.has(e.input)).map((e) => e.input))];
    return names.length === 1 && a.entries.every((e) => !known.has(e.input)) ? names[0]! : null;
  };
  // Rows of an axle that isn't driven go; so do rows still pointing at a device nothing brought (the game would complain).
  // A given axle keeps its wheel shafts when the differential added for it is the one they name.
  const drop = new Set(
    axles
      .filter((a) => (given.has(a.index) ? a.entries.length > 0 && awaited(a) === null : (a.driveable && !a.driven) || (!a.driveable && a.entries.some((e) => !known.has(e.input)))))
      .map((a) => a.index),
  );
  // The gearbox set keeps what leads to a device our axles take power from; the rest of its own
  // car's driveline feeds nothing here (a centre differential turning a shaft to nowhere lets all
  // the power out that way). When the axles take nothing from it, it ends at the gearbox itself.
  const kept = (rows: readonly PtRow[]) => {
    const taken = new Set([...axleRows.flatMap((r, i) => (drop.has(input.axles[i]!.index) ? [] : r.map((x) => x.input))), ...bodyRows.map((r) => r.input)]);
    let ends = rows.filter((r) => taken.has(r.name));
    if (!ends.length) ends = rows.filter((r) => /gearbox/i.test(r.type));
    if (!ends.length) return [...rows];
    // What takes power for something other than the wheels: the dump truck's hydraulic pump, which steers it and lifts its bed.
    // And what turns a wheel of its own: the ATV's brake discs sit on its gearbox's shafts, one a side, and steer it.
    const ownWheels = new Set(input.gearbox ? wheelNames(input.gearbox, ['rotators', 'pressureWheels', 'hubWheels', 'wheels']) : []);
    ends = [...ends, ...rows.filter((r) => TAKE_OFF.test(r.type) || (typeof r.options?.connectedWheel === 'string' && ownWheels.has(r.options.connectedWheel)))];
    const keep = new Set<string>();
    for (const todo = ends.map((r) => r.name); todo.length; ) {
      const name = todo.pop()!;
      if (keep.has(name)) continue;
      keep.add(name);
      for (const r of rows) if (r.name === name) todo.push(r.input);
    }
    return rows.filter((r) => keep.has(r.name));
  };
  boxRows = kept(boxRows);
  const boxDrop = new Set(allBoxRows.filter((r) => !boxRows.includes(r)).map((r) => r.name));
  const source = boxRows.length ? gearboxOutput(boxRows) : null;
  const out: JbeamValue[][] = [];
  const add = (row: JbeamValue[]) => out.push(row);
  /** The gearbox set's differentials with fewer than two outputs in use once the plan is made. */
  const boxLock = () => {
    const uses = new Map<string, Set<number>>();
    const use = (name: string, index: number) => uses.set(name, (uses.get(name) ?? new Set()).add(index));
    for (const r of [...boxRows, ...bodyRows]) use(r.input, r.index);
    for (const row of out) if (typeof row[2] === 'string' && typeof row[3] === 'number') use(row[2], row[3]);
    axleRows.forEach((rows, i) => {
      const a = input.axles[i]!;
      if (drop.has(a.index)) return;
      for (const r of rows) {
        const to = rewire.get(a.index)?.get(r.name);
        use(to ? to[0] : r.input, to ? to[1] : r.index);
      }
    });
    return new Set(boxRows.filter((r) => r.type === 'differential' && (uses.get(r.name)?.size ?? 0) < 2).map((r) => r.name));
  };
  // One axle can be driven by another's hub (the ATV's chains, a side each): that's as good as joined when the line leads back to the gearbox.
  const feeder = new Map(axleRows.flatMap((rows, i) => (drop.has(input.axles[i]!.index) ? [] : rows.map((r) => [r.name, r.input] as const))));
  const leadsBack = (device: string) => {
    const seen = new Set<string>();
    for (let at: string | undefined = device; at !== undefined && !seen.has(at); at = feeder.get(at)) {
      if (boxNames.has(at)) return true;
      seen.add(at);
    }
    return false;
  };
  const resolved = (a: AxlePlan) => a.entries.every((e) => known.has(e.input) && (settings.layout === 'auto' ? leadsBack(e.input) || !feeder.has(e.input) : !axleRows.some((rows, i) => input.axles[i]!.index !== a.index && rows.some((r) => r.name === e.input))));

  if (!source) {
    if (driven.length) problems.push('Fit a gearbox so the engine can reach the wheels.');
    for (const a of driven) a.via = a.entries.map((e) => e.input).join(', ');
    return { source, axles, rows: null, rewire, drop, boxDrop, boxLock: new Set(), path: powerPath([...engineRows, ...axleRows.flatMap((rows, i) => (drop.has(input.axles[i]!.index) ? [] : rows))]), givenFinalDrive: null, problems };
  }

  const feed = (a: AxlePlan, from: string, index: number) => {
    const shaft = `jbf_driveshaft_${a.index + 1}`;
    add(['shaft', shaft, from, index]);
    const m = new Map<string, [string, number]>();
    for (const e of a.entries) m.set(e.device, [shaft, 1]);
    rewire.set(a.index, m);
    a.via = from === source ? 'a drive shaft from the gearbox' : `a drive shaft from ${from}`;
  };
  // The final drive of the differential the gearbox's own car had, for the one we add (a gearbox
  // with none in it expects the axle to gear it down).
  const boxFinal = allBoxRows.map((r) => (r.type === 'differential' && boxDrop.has(r.name) ? r.options?.gearRatio : undefined)).find((v): v is number => typeof v === 'number' && v > 1.5);
  const givenRatio = Math.round((settings.finalDrive ?? boxFinal ?? DEFAULT_FINAL_DRIVE) * 100) / 100;
  const give = (a: AxlePlan, from: string, index: number) => {
    const i = axles.indexOf(a);
    const pair = pairs[i]!;
    const shaft = `jbf_driveshaft_${a.index + 1}`;
    add(['shaft', shaft, from, index]);
    const waiting = a.entries.length ? awaited(a) : null;
    const diff = waiting ?? `jbf_differential_${a.index + 1}`;
    add(['differential', diff, shaft, 1, { ...diffOptions(settings.axleDiff ?? 'open', 0.5), gearRatio: givenRatio, friction: 2, uiName: `${a.name} differential`, defaultVirtualInertia: 0.25 }]);
    if (!waiting) {
      add(['shaft', `jbf_halfshaft_${pair.L}`, diff, 1, { connectedWheel: pair.L, friction: 1.5, uiName: `${a.name} left half-shaft` }]);
      add(['shaft', `jbf_halfshaft_${pair.R}`, diff, 2, { connectedWheel: pair.R, friction: 1.5, uiName: `${a.name} right half-shaft` }]);
    }
    a.via = 'a differential and half-shafts added for it (the suspension has none)';
  };
  const connect = (a: AxlePlan, from: string, index: number) => (given.has(a.index) ? give(a, from, index) : feed(a, from, index));
  // Split one output between groups of axles with differentials, as a binary tree.
  let n = 0;
  const split = (groups: AxlePlan[][], from: string, index: number, share: number, type: CentreDiff) => {
    const flat = groups.flat();
    if (flat.length === 1) return connect(flat[0]!, from, index);
    const [first, second] = groups.length > 1 ? [groups[0]!, groups.slice(1).flat()] : [flat.slice(0, 1), flat.slice(1)];
    const name = n++ ? `jbf_centre_diff_${n}` : 'jbf_centre_diff';
    add(['differential', name, from, index, diffOptions(type, groups.length > 1 ? share : 0.5)]);
    split([first], name, 1, 0.5, 'locked');
    split([second], name, 2, 0.5, 'locked');
  };

  if (driven.length === 1 || driven.every((a) => !given.has(a.index) && resolved(a))) {
    // One axle (or it's all connected already): leave what's connected, add a shaft where the input is missing.
    for (const a of driven) {
      if (given.has(a.index)) {
        give(a, source, 1);
        continue;
      }
      if (resolved(a)) {
        a.via = a.entries.map((e) => e.input).join(', ');
        continue;
      }
      feed(a, source, 1);
    }
  } else {
    // A gearbox that brings its own transfer case, with one axle already on it (a pickup's front
    // drive shaft on the transfer case's front output): the other axle goes on the output left
    // free. Hung off the last device in the line, both axles sat behind the front output, which
    // the game leaves disconnected until four-wheel drive is chosen, and the car didn't move.
    const settled = driven.filter((a) => !given.has(a.index) && resolved(a));
    const open = driven.filter((a) => !settled.includes(a));
    const inUse = new Map<string, Set<number>>();
    const use = (name: string, index: number) => inUse.set(name, (inUse.get(name) ?? new Set<number>()).add(index));
    for (const r of [...boxRows, ...bodyRows]) use(r.input, r.index);
    for (const a of settled) for (const e of a.entries) use(e.input, e.index);
    const free = boxRows.filter((r) => r.type === 'differential').flatMap((r) => [1, 2].filter((i) => !inUse.get(r.name)?.has(i)).map((i) => ({ name: r.name, index: i })));
    if (settled.length && open.length === 1 && free.length) {
      connect(open[0]!, free[0]!.name, free[0]!.index);
      for (const a of settled) a.via = a.entries.map((e) => e.input).join(', ');
    } else {
      const fronts = driven.filter((a) => a.front);
      const rears = driven.filter((a) => !a.front);
      const groups = [fronts, rears].filter((g) => g.length);
      split(groups, source, 1, settings.frontShare, settings.centre);
      for (const a of driven) a.via = `the centre differential (${Math.round(settings.frontShare * 100)}% front)`;
      if (groups.some((g) => g.length > 1)) problems.push('Tandem axles share their end’s torque through a locked differential: check it in game.');
    }
  }
  for (const a of axles) if (!a.driven) a.via = a.driveable ? 'not driven (rolls freely)' : boxFed(a) ? a.entries.map((e) => e.input).join(', ') : 'no differential';
  // The line as it will be in the game: the engine, what's left of the gearbox set, what we add, and the axles as rewired.
  const locked = boxLock();
  const text = (v: JbeamValue | undefined) => (typeof v === 'string' ? v : '');
  const addedRows = out.map((row) => ({ part: '', type: text(row[0]), name: text(row[1]), input: text(row[2]), index: typeof row[3] === 'number' ? row[3] : 1, ...(isJbeamObject(row[4]) ? { options: row[4] } : {}), added: true }));
  const axleLine = axleRows.flatMap((rows, i) => {
    const a = input.axles[i]!;
    if (drop.has(a.index)) return [];
    return rows.map((r) => {
      const to = rewire.get(a.index)?.get(r.name);
      return to ? { ...r, input: to[0], index: to[1] } : r;
    });
  });
  const boxLine = boxRows.map((r) => (locked.has(r.name) ? { ...r, options: { ...r.options, diffType: 'locked' } } : r));
  const path = powerPath([...engineRows, ...boxLine, ...bodyRows, ...addedRows, ...axleLine]);
  return { source, axles, rows: out.length ? [['type', 'name', 'inputName', 'inputIndex'], ...out] : null, rewire, drop, boxDrop, boxLock: locked, path, givenFinalDrive: given.size ? givenRatio : null, problems };
}

/** Apply the plan to the gearbox's (transplanted) parts: its dropped devices' rows go, its one-output differentials lock. */
export function applyDrivetrainToGearbox(parts: Record<string, JbeamObject>, plan: DrivetrainPlan): string[] {
  const changed: string[] = [];
  if (!plan.boxDrop.size && !plan.boxLock.size) return changed;
  for (const [part, body] of Object.entries(parts)) {
    const table = body.powertrain;
    if (!Array.isArray(table) || !Array.isArray(table[0])) continue;
    const n = table[0].map(String).indexOf('name');
    if (n < 0) continue;
    let touched = false;
    const rows: JbeamValue[] = [table[0]];
    for (const row of table.slice(1)) {
      const name = Array.isArray(row) ? row[n] : undefined;
      if (!Array.isArray(row) || typeof name !== 'string') {
        rows.push(row);
      } else if (plan.boxDrop.has(name)) {
        touched = true;
      } else if (plan.boxLock.has(name)) {
        const last = row[row.length - 1];
        const options = last !== undefined && !Array.isArray(last) && typeof last === 'object' && last !== null ? last : null;
        rows.push(options ? [...row.slice(0, -1), { ...options, diffType: 'locked' }] : [...row, { diffType: 'locked' }]);
        touched = true;
      } else rows.push(row);
    }
    if (!touched) continue;
    if (rows.some((r) => Array.isArray(r) && typeof r[n] === 'string' && r !== table[0])) body.powertrain = rows;
    else delete body.powertrain;
    changed.push(part);
  }
  return changed;
}

/** Apply the plan to one axle's (transplanted) parts: rewire its entry devices, or drop its rows when it isn't driven. */
export function applyDrivetrainToAxle(parts: Record<string, JbeamObject>, plan: DrivetrainPlan, axleIndex: number): string[] {
  const changed: string[] = [];
  const dropAll = plan.drop.has(axleIndex);
  const wires = plan.rewire.get(axleIndex);
  if (!dropAll && !wires) return changed;
  for (const [part, body] of Object.entries(parts)) {
    const table = body.powertrain;
    if (!Array.isArray(table) || !Array.isArray(table[0])) continue;
    const header = table[0].map(String);
    const [n, i, x] = [header.indexOf('name'), header.indexOf('inputName'), header.indexOf('inputIndex')];
    if (n < 0 || i < 0) continue;
    let touched = false;
    const rows: JbeamValue[] = [table[0]];
    for (const row of table.slice(1)) {
      if (!Array.isArray(row) || typeof row[n] !== 'string') {
        rows.push(row);
        continue;
      }
      if (dropAll) {
        touched = true;
        continue;
      }
      const to = wires?.get(row[n]);
      if (!to) {
        rows.push(row);
        continue;
      }
      const copy = [...row];
      copy[i] = to[0];
      if (x >= 0) copy[x] = to[1];
      rows.push(copy);
      touched = true;
    }
    if (touched) {
      if (dropAll) delete body.powertrain;
      else body.powertrain = rows;
      changed.push(part);
    }
  }
  return changed;
}

/** How another suspension for an axle joins the car's driveline while it is the one installed. */
export interface AlternatePlan {
  /** Its devices that go. */
  drop: Set<string>;
  /** Device → the input it takes instead. */
  rewire: Map<string, [string, number]>;
  /** Devices added to its root part: type, name, inputName, inputIndex, options. */
  rows: JbeamValue[][];
}

/**
 * The suspensions an axle offers beside the fitted one come wired for their own car: the desert
 * truck's rear axle asked for a "driveshaft" that only the fitted ETK suspension brought, so with the
 * truck's installed the engine revved and the car stood still. Each takes its power from the same
 * device as the fitted suspension does, and rolls freely on an axle that isn't driven.
 */
export function planAlternate(plan: DrivetrainPlan, axleIndex: number, fitted: Readonly<Record<string, JbeamObject>>, parts: Readonly<Record<string, JbeamObject>>): AlternatePlan {
  const out: AlternatePlan = { drop: new Set(), rewire: new Map(), rows: [] };
  const axle = plan.axles.find((a) => a.index === axleIndex);
  const rows = powertrainRows(parts);
  const own = new Set(rows.map((r) => r.name));
  const entries = rows.filter((r) => !own.has(r.input));
  const all = () => {
    for (const r of rows) out.drop.add(r.name);
    return out;
  };
  if (!axle) return out;
  const text = (v: JbeamValue | undefined) => (typeof v === 'string' ? v : '');
  const added = (plan.rows ?? []).slice(1);
  // The shafts the plan put straight on the wheels turn this suspension's as well.
  const wheelsOf = (p: Readonly<Record<string, JbeamObject>>) => new Set(wheelNames(p));
  const mine = wheelsOf(parts);
  if (axle.given && added.some((r) => isJbeamObject(r[4]) && mine.has(text(r[4].connectedWheel)) && text(r[1]).startsWith('jbf_halfshaft_'))) return all();
  // A differential outside the suspension (the gearbox's own, or the one added for this axle) turns its wheel shafts.
  const outside = axle.given || (!axle.driveable && !plan.drop.has(axleIndex) && axle.entries.length > 0) ? axle.entries[0]?.input : undefined;
  if (!axle.driven && !outside) return all();
  const diff = rows.find((r) => r.type === 'differential');
  if (outside) {
    if (!diff) for (const e of entries) out.rewire.set(e.name, [outside, e.index]);
    else {
      // Its own differential, and what led to it, would gear the drive down twice.
      for (let at: PtRow | undefined = diff; at && !out.drop.has(at.name); ) {
        out.drop.add(at.name);
        const from: string = at.input;
        at = rows.find((r) => r.name === from);
      }
      for (const r of rows) if (r.input === diff.name) out.rewire.set(r.name, [outside, r.index]);
    }
    return out;
  }
  const first = axle.entries[0];
  if (!first) return all();
  const feed = plan.rewire.get(axleIndex)?.get(first.device) ?? ([first.input, first.index] as [string, number]);
  if (diff) {
    for (const e of entries) out.rewire.set(e.name, feed);
    return out;
  }
  // No differential in this one, and the fitted one's left with it: it gets one of its own.
  const ratio = powertrainRows(fitted).find((r) => r.type === 'differential')?.options?.gearRatio;
  const names = [...new Set(entries.map((e) => e.input))];
  const name = names.length === 1 ? names[0]! : `jbf_differential_${axleIndex + 1}`;
  out.rows.push(['differential', name, feed[0], feed[1], { diffType: 'open', gearRatio: typeof ratio === 'number' && ratio > 0 ? ratio : DEFAULT_FINAL_DRIVE, friction: 2, uiName: `${axle.name} differential`, defaultVirtualInertia: 0.25 }]);
  if (entries.length) for (const e of entries) out.rewire.set(e.name, [name, /L\d*(_\w+)?$/.test(e.name) ? 1 : /R\d*(_\w+)?$/.test(e.name) ? 2 : e.index]);
  else
    for (const [side, index] of [['L', 1], ['R', 2]] as const)
      for (const w of mine) if (new RegExp(`${side}\\d*(_\\w+)?$`).test(w)) out.rows.push(['shaft', `jbf_halfshaft_${w}`, name, index, { connectedWheel: w, friction: 1.5 }]);
  return out;
}

/** Apply it to the suspension's (transplanted) parts; returns the parts changed. */
export function applyAlternate(parts: Record<string, JbeamObject>, root: string, plan: AlternatePlan): string[] {
  const changed = new Set<string>();
  for (const [part, body] of Object.entries(parts)) {
    const table = body.powertrain;
    if (!Array.isArray(table) || !Array.isArray(table[0])) continue;
    const header = table[0].map(String);
    const [n, i, x] = [header.indexOf('name'), header.indexOf('inputName'), header.indexOf('inputIndex')];
    if (n < 0 || i < 0) continue;
    const rows = table.flatMap((row, at): JbeamValue[] => {
      const name = at > 0 && Array.isArray(row) ? row[n] : undefined;
      if (typeof name !== 'string' || !Array.isArray(row)) return [row];
      const to = plan.rewire.get(name);
      if (!to && !plan.drop.has(name)) return [row];
      changed.add(part);
      if (!to) return [];
      const copy = [...row];
      copy[i] = to[0];
      if (x >= 0) copy[x] = to[1];
      return [copy];
    });
    if (!changed.has(part)) continue;
    if (rows.slice(1).some(Array.isArray)) body.powertrain = rows;
    else delete body.powertrain;
  }
  const body = parts[root];
  if (body && plan.rows.length) {
    const standard = ['type', 'name', 'inputName', 'inputIndex'];
    const table = Array.isArray(body.powertrain) && Array.isArray(body.powertrain[0]) ? body.powertrain : [standard];
    const header = (table[0] as JbeamValue[]).map(String);
    body.powertrain = [...table, ...plan.rows.map((r): JbeamValue => [...header.map((h) => r[standard.indexOf(h)] ?? ''), ...r.slice(4)])];
    changed.add(root);
  }
  return [...changed];
}

const isGearbox = (type: string) => /gearbox$/i.test(type);

/**
 * Another gearbox the car offers, made to turn what the fitted one does: it keeps what leads from the
 * engine to its gears (its clutch or converter) and gets the fitted one's line from there to the axles
 * (transfer case, shafts, final drive), with the settings of those devices. Its own car's line goes,
 * or the rear axle would wait for a shaft that isn't there. `fitted` has the plan applied already.
 * Returns the parts changed.
 */
export function joinOtherGearbox(fitted: Readonly<Record<string, JbeamObject>>, parts: Record<string, JbeamObject>, root: string): string[] {
  const unique = (rows: readonly PtRow[]) => [...new Map(rows.map((r) => [r.name, r] as const).reverse()).values()].reverse();
  const from = unique(powertrainRows(fitted));
  const here = unique(powertrainRows(parts));
  const mainOf = (rows: readonly PtRow[]) => rows.find((r) => isGearbox(r.type))?.name ?? gearboxOutput(rows);
  const main = mainOf(from);
  const own = mainOf(here);
  if (!main || !own || !parts[root]) return [];
  // What the fitted one has after its gears.
  const line: PtRow[] = [];
  for (const todo = [main]; todo.length; ) {
    const name = todo.pop()!;
    for (const r of from) if (r.input === name && !line.includes(r)) {
      line.push(r);
      todo.push(r.name);
    }
  }
  // What this one has up to its gears, with what those steps drive beside the wheels.
  const keep = new Set<string>();
  for (let at: string | undefined = own; at !== undefined && !keep.has(at); ) {
    const name: string = at;
    keep.add(name);
    at = here.find((r) => r.name === name)?.input;
    if (!here.some((r) => r.name === at)) break;
  }
  for (const r of here) if (TAKE_OFF.test(r.type) && keep.has(r.input)) keep.add(r.name);
  const changed = new Set<string>();
  const lineNames = new Set(line.map((r) => r.name));
  for (const [part, body] of Object.entries(parts)) {
    // The settings of devices it no longer has would be read as the new ones'.
    for (const name of lineNames) if (!keep.has(name) && isJbeamObject(body[name])) {
      delete body[name];
      changed.add(part);
    }
    const table = body.powertrain;
    if (!Array.isArray(table) || !Array.isArray(table[0])) continue;
    const n = table[0].map(String).indexOf('name');
    const rows = table.filter((row, i) => i === 0 || !Array.isArray(row) || typeof row[n] !== 'string' || keep.has(row[n]));
    if (rows.length === table.length) continue;
    changed.add(part);
    if (rows.slice(1).some(Array.isArray)) body.powertrain = rows;
    else delete body.powertrain;
  }
  // The line's settings may be variables of the fitted one's: as they come to there.
  const vars = variableDefaults(Object.values(fitted));
  const nodes = new Set(Object.values(parts).flatMap((p) => [...definedNodes(p).keys()]));
  const worked = (v: JbeamValue): JbeamValue => {
    if (typeof v === 'string' && v.startsWith('$=')) return v.replace(/\$(?!components)[A-Za-z_]\w*/g, (name) => String(vars.get(name) ?? name));
    if (typeof v === 'string' && v.startsWith('$')) return vars.get(v) ?? v;
    if (Array.isArray(v)) return v.map(worked);
    if (!isJbeamObject(v)) return v;
    // Points of the fitted gearbox this one doesn't have.
    const gone = (x: JbeamValue) => [x].flat().some((id) => typeof id === 'string' && id.startsWith('g_') && !nodes.has(id));
    return Object.fromEntries(Object.entries(v).filter(([k, x]) => !(/:$/.test(k) && gone(x))).map(([k, x]) => [k, worked(x)]));
  };
  const body = parts[root];
  const standard = ['type', 'name', 'inputName', 'inputIndex'];
  const added: JbeamValue[][] = [...(main === own || keep.has(main) ? [] : [['shaft', main, own, 1]]), ...line.map((r): JbeamValue[] => [r.type, r.name, r.input, r.index, ...(r.options ? [worked(r.options)] : [])])];
  if (added.length) {
    const table = Array.isArray(body.powertrain) && Array.isArray(body.powertrain[0]) ? body.powertrain : [standard];
    const header = (table[0] as JbeamValue[]).map(String);
    body.powertrain = [...table, ...added.map((r): JbeamValue => [...header.map((h) => r[standard.indexOf(h)] ?? ''), ...r.slice(4)])];
    changed.add(root);
  }
  for (const name of lineNames) {
    const settings = Object.assign({}, ...Object.values(fitted).map((p) => (isJbeamObject(p[name]) ? p[name] : {}))) as JbeamObject;
    if (Object.keys(settings).length) body[name] = worked(settings);
  }
  return [...changed];
}
