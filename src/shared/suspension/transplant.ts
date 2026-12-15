import type { OptionValue } from '../project/schema';
import { namedMeshes } from '../jbeam/meshFormula';
import { isJbeamObject, type JbeamObject, type JbeamValue } from '../jbeam/parse';
import { turnedOffset } from '../jbeam/placing';
import { readTable } from '../jbeam/tables';
import { transformPoint, type M } from '../mesh/meshEdit';
import { trackMatrix, trackMoves, type TrackChange } from './track';
import { STABILITY_DT, STABILITY_OK } from '../proxy/derive';
import { mountsHolding } from '../proxy/hold';
import { firstSlotType, slotTypesOf } from '../jbeam/slots';

/**
 * Bringing a stock suspension's jbeam into another car. The set's parts are
 * renamed so they can't clash (parts and slot types get the mod's prefix,
 * nodes an axle prefix), moved with the meshes, and every beam that reached
 * the original car's body is re-attached to the new car's nearest body node.
 * Flexbodies point at the meshes as exported, and tuning values replace the
 * variables' defaults.
 */

export type V3 = [number, number, number];

/** The numbers in a part's components, as formulas name them ("$components.dualyOffsets_R.offsetInner"). */
export function componentValues(part: JbeamObject): [string, number][] {
  const walk = (o: JbeamObject, path: string): [string, number][] =>
    Object.entries(o).flatMap(([k, v]): [string, number][] => (typeof v === 'number' || typeof v === 'boolean' ? [[`${path}.${k}`, Number(v)]] : isJbeamObject(v) ? walk(v, `${path}.${k}`) : []));
  return isJbeamObject(part.components) ? walk(part.components, '$components') : [];
}

/** The defaults of a part's variables table ($caster_F → 0…), and its components. */
export function variableDefaults(parts: Iterable<JbeamObject>): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of parts) {
    for (const [k, v] of componentValues(p)) out.set(k, v);
    const t = p.variables;
    if (!Array.isArray(t) || !Array.isArray(t[0])) continue;
    const col = t[0].map(String).indexOf('default');
    for (const row of t.slice(1)) if (Array.isArray(row) && typeof row[0] === 'string' && typeof row[col] === 'number') out.set(row[0], row[col]);
  }
  return out;
}

/**
 * A coordinate as a number: plain numbers, a "$variable" or a "$=…" formula of the kind the game's
 * files place things with: numbers, variables, components, + - * / and brackets
 * ("$=-1.147-$caster_F"), "$loadPosition == nil and 0 or $loadPosition" and
 * "case($trackwidth_F == nil, $trackoffset_F+0.3, $trackwidth_F)". A variable nobody sets counts as
 * nil where that's asked, else as 0. NaN when it can't be worked out.
 */
export function coordinate(v: JbeamValue | undefined, vars: ReadonlyMap<string, number>): number {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string' || !v.startsWith('$')) return NaN;
  const src = v.startsWith('$=') ? v.slice(2) : v;
  const tokens = src.match(/\$components(?:\.[A-Za-z_][A-Za-z0-9_]*)+|\$[A-Za-z_][A-Za-z0-9_]*|[A-Za-z]+|\d+\.?\d*(?:[eE][-+]?\d+)?|\.\d+|[=~<>]=|[-+*/(),<>]/g) ?? [];
  if (tokens.join('') !== src.replace(/\s+/g, '')) return NaN;
  type Val = number | boolean | undefined;
  let i = 0;
  let bad = false;
  const num = (x: Val) => Number(x ?? 0);
  const yes = (x: Val) => x !== undefined && x !== false;
  const expect = (t: string) => {
    if (tokens[i++] !== t) bad = true;
  };
  const atom = (): Val => {
    const t = tokens[i++];
    if (t === '-') return -num(atom());
    if (t === '+') return num(atom());
    if (t === 'not') return !yes(atom());
    if (t === '(') {
      const r = either();
      expect(')');
      return r;
    }
    if (t === 'case') {
      expect('(');
      const when = either();
      expect(',');
      const a = either();
      expect(',');
      const b = either();
      expect(')');
      return yes(when) ? a : b;
    }
    if (t === 'nil') return undefined;
    if (t === 'true' || t === 'false') return t === 'true';
    if (t?.startsWith('$')) return vars.get(t);
    if (t === undefined || !/^[\d.]/.test(t)) bad = true;
    return Number(t);
  };
  const product = (): Val => {
    let r = atom();
    while (tokens[i] === '*' || tokens[i] === '/') r = tokens[i++] === '*' ? num(r) * num(atom()) : num(r) / num(atom());
    return r;
  };
  const sum = (): Val => {
    let r = product();
    while (tokens[i] === '+' || tokens[i] === '-') r = tokens[i++] === '+' ? num(r) + num(product()) : num(r) - num(product());
    return r;
  };
  const compared = (): Val => {
    const a = sum();
    const op = tokens[i] ?? '';
    if (!/^(?:[=~<>]=|[<>])$/.test(op)) return a;
    i++;
    const b = sum();
    const same = a === undefined || b === undefined ? a === b : num(a) === num(b);
    return op === '==' ? same : op === '~=' ? !same : op === '<' ? num(a) < num(b) : op === '>' ? num(a) > num(b) : op === '<=' ? num(a) <= num(b) : num(a) >= num(b);
  };
  const both = (): Val => {
    let r = compared();
    while (tokens[i] === 'and') {
      i++;
      const b = compared();
      if (yes(r)) r = b;
    }
    return r;
  };
  const either = (): Val => {
    let r = both();
    while (tokens[i] === 'or') {
      i++;
      const b = both();
      if (!yes(r)) r = b;
    }
    return r;
  };
  const r = either();
  return i === tokens.length && !bad ? num(r) : NaN;
}

/**
 * Node id → position, from a part's nodes table (rows of [id, x, y, z, …]; option objects skipped).
 * Every row counts, formula positions included (worked out with the variables' defaults): a node
 * missed here was taken for one of the original car's and renamed onto the new car's body.
 */
export function definedNodes(part: JbeamObject, vars: ReadonlyMap<string, number> = variableDefaults([part])): Map<string, V3> {
  const out = new Map<string, V3>();
  const table = part.nodes;
  if (!Array.isArray(table)) return out;
  for (const row of table.slice(1)) {
    if (!Array.isArray(row) || typeof row[0] !== 'string' || row.length < 4) continue;
    const p = [coordinate(row[1], vars), coordinate(row[2], vars), coordinate(row[3], vars)] as V3;
    out.set(row[0], p.map((c) => (Number.isFinite(c) ? c : 0)) as V3);
  }
  return out;
}

/** Node id → nodeWeight (kg), from a part's nodes table (the game's default, 25, when none is set). */
export function definedWeights(part: JbeamObject, vars: ReadonlyMap<string, number> = variableDefaults([part])): Map<string, number> {
  const out = new Map<string, number>();
  if (!Array.isArray(part.nodes)) return out;
  try {
    for (const r of readTable(part.nodes).records) {
      if (typeof r.values.id !== 'string') continue;
      const w = coordinate(r.options.nodeWeight ?? 25, vars);
      out.set(r.values.id, Number.isFinite(w) && w > 0 ? w : 25);
    }
  } catch {
    // not a table: no weights
  }
  return out;
}

/** Every string anywhere in a value (for finding node references). */
export function collectStrings(value: JbeamValue | undefined, out: Set<string>): void {
  if (typeof value === 'string') out.add(value);
  else if (Array.isArray(value)) for (const v of value) collectStrings(v, out);
  else if (isJbeamObject(value)) for (const v of Object.values(value)) collectStrings(v, out);
}

/** Nodes the parts use but don't define: the original car's body nodes they attach to. */
export function externalNodeRefs(parts: Record<string, JbeamObject>, vehicleNodes: ReadonlyMap<string, V3>): Record<string, V3> {
  const own = new Set<string>();
  for (const p of Object.values(parts)) for (const id of definedNodes(p).keys()) own.add(id);
  const refs = new Set<string>();
  for (const p of Object.values(parts)) {
    for (const [section, v] of Object.entries(p)) if (!['information', 'slotType', 'slots', 'slots2', 'flexbodies', 'variables', 'nodes'].includes(section)) collectStrings(v, refs);
  }
  const out: Record<string, V3> = {};
  for (const r of refs) {
    const pos = vehicleNodes.get(r);
    if (pos && !own.has(r)) out[r] = pos;
  }
  return out;
}

/** The car's own rows with a corner on a set's points. */
type HomeRows = readonly { ids: readonly string[]; options?: Readonly<Record<string, OptionValue>> | undefined }[] | undefined;

export interface TransplantInput {
  parts: Record<string, JbeamObject>;
  /** The root part (the suspension itself). */
  root: string;
  anchors: Record<string, V3>;
  /** Where the set moved to (the same shift as its meshes), BeamNG space. */
  offset: V3;
  /** Prefix for part names and slot types, e.g. "mymod_F_". */
  partPrefix: string;
  /** Prefix for node ids, e.g. "f_". */
  nodePrefix: string;
  /**
   * The new car's nodes the suspension can attach to. With a weight, a node too light for the
   * beams that would land on it is passed over for the next nearest.
   */
  target: readonly { id: string; pos: V3; weight?: number; /** false: another set's node (an engine's), never bolted to. */ structural?: boolean; /** Barely held by its own car (a point the game only steers by): passed over for a bolt. */ loose?: boolean }[];
  /** How stiff the bolts onto it are (N/m); a body of the app's own takes the usual. */
  bolt?: number;
  /** Every node of the new car, whatever part it's on: where the set's props can still hang on its own car's points. */
  allNodes?: readonly { id: string; pos: V3 }[];
  /** Original mesh name → exported mesh name (meshes not exported are dropped from flexbodies). */
  meshNames: Readonly<Record<string, string>>;
  /** Variable name ($springheight_F…) → value to use as its default. */
  tuning: Readonly<Record<string, number>>;
  /**
   * Slots the set declares for parts it doesn't bring (an engine's transmission slot) that
   * should take another transplanted set instead: original slot type → its new slot type and part.
   */
  slotRewrites?: Readonly<Record<string, { slotType: string; part: string }>>;
  /**
   * Nodes the set uses that another transplanted set defines (an engine's mounts on the gearbox's
   * nodes): original id → that set's renamed id. Taken before the nearest-body-node attachment.
   */
  linkedNodes?: Readonly<Record<string, string>>;
  /**
   * The new car's node group for meshes that were bound to groups only the original car had (its
   * body, its radiator…). Without one, such groups are left as they were.
   */
  fallbackGroup?: string;
  /** The set's own nodes its car's body also held (the Autobello's fx0): bolted to the new body. */
  held?: readonly string[];
  /** The set is where it was on its own car: held by that car's own beams, not by bolts. Not with a track change or an offset. */
  home?: { joints: readonly { node: string; to: string; options?: Readonly<Record<string, OptionValue>> | undefined }[]; without: readonly string[]; tris?: HomeRows; bars?: HomeRows; /** Rails of the body its nodes slide on there. */ rails?: readonly string[] };
  /** The axle's track against the set's own: hubs slide out, arms stretch from their inner ends, the wheel slots follow (see suspension/track.ts). Unset: as the game made it. */
  track?: TrackChange;
  /**
   * Original mesh name → the matrix (car space, after `offset`) of the move, turn or resize the user
   * gave that mesh on its own, with its track move. The set's nodes follow the meshes that ride on them.
   */
  meshTransforms?: Readonly<Record<string, M>>;
  /**
   * The set carries its own copies of its wheels and tyres (an axle beyond the first of its end): their
   * slot types and the hub nodes are renamed like everything else, so two axles of one end can't clash.
   * Unset: the wheel slots stay the game's (every wheel of that lug count fits) and the hub nodes keep
   * the names the game's wheel parts state.
   */
  ownWheels?: boolean;
}

/** A wheel, tyre or hubcap slot type of the game's common parts (wheel_F_5, tire_R_15x7, hubcap_F_13…). */
const GAME_WHEEL_SLOT = /^(wheel|tire|hubcap|trimring)_[FR](?:_|$)/i;

/**
 * The set's steering travel scaled by `k` (a twin-steer truck's second axle turns less): the
 * `factor` of every steering hydro (hydros and torsionHydros rows that name a steeringWheelLock).
 * 1 returns the parts as they are.
 */
export function scaleSteering(parts: Record<string, JbeamObject>, k: number): Record<string, JbeamObject> {
  if (!(k >= 0) || k === 1) return parts;
  const scaleDict = (d: JbeamObject): JbeamObject => (typeof d.factor === 'number' && 'steeringWheelLock' in d ? { ...d, factor: d.factor * k } : d);
  const out: Record<string, JbeamObject> = {};
  for (const [name, body] of Object.entries(parts)) {
    let changed = false;
    const copy: JbeamObject = { ...body };
    for (const section of ['hydros', 'torsionHydros'] as const) {
      const t = body[section];
      if (!Array.isArray(t)) continue;
      copy[section] = t.map((el) => {
        if (isJbeamObject(el)) return scaleDict(el);
        if (!Array.isArray(el)) return el;
        const last = el[el.length - 1];
        return isJbeamObject(last) ? [...el.slice(0, -1), scaleDict(last)] : el;
      });
      changed = true;
    }
    out[name] = changed ? copy : body;
  }
  return out;
}

/** Node groups a set makes: groups in its nodes tables, and the wheel groups its wheels create at spawn. */
export function setGroups(parts: Record<string, JbeamObject>): Set<string> {
  const out = new Set<string>();
  const add = (g: JbeamValue | undefined) => {
    if (typeof g === 'string' && g) out.add(g);
    else if (Array.isArray(g)) for (const x of g) if (typeof x === 'string' && x) out.add(x);
  };
  for (const p of Object.values(parts)) {
    // Groups come as option rows ({"group": …}) or on a node's own row (["rh1r", x, y, z, {"group": …}]):
    // missing the second re-pinned meshes on those groups to the body, and they stretched.
    if (Array.isArray(p.nodes))
      for (const row of p.nodes) {
        if (isJbeamObject(row)) add(row.group);
        else if (Array.isArray(row)) for (const cell of row) if (isJbeamObject(cell)) add(cell.group);
      }
    for (const section of ['pressureWheels', 'hubWheels', 'wheels']) {
      const table = p[section];
      if (!Array.isArray(table) || !Array.isArray(table[0])) continue;
      const h = table[0].map(String);
      for (const row of table.slice(1)) {
        if (isJbeamObject(row)) {
          add(row.group);
          add(row.hubGroup);
        } else if (Array.isArray(row)) for (const k of ['group', 'hubGroup']) if (h.includes(k)) add(row[h.indexOf(k)]);
      }
    }
  }
  return out;
}

/** Point rewritten slots at their new slot type and default part. */
function rewriteSlots(table: JbeamValue, rewrites: Readonly<Record<string, { slotType: string; part: string }>>): JbeamValue {
  if (!Array.isArray(table) || !Array.isArray(table[0])) return table;
  const h = (table[0]).map(String);
  const typeCol = h.includes('name') ? h.indexOf('name') : h.indexOf('type');
  const defCol = h.indexOf('default');
  const allowCol = h.indexOf('allowTypes');
  return table.map((row, i) => {
    if (i === 0 || !Array.isArray(row) || typeof row[typeCol] !== 'string') return row;
    const r = rewrites[row[typeCol]];
    if (!r) return row;
    // That set is put in its place on its own: what this slot did to the part it held is in there already.
    return row.map((c, j) => (isJbeamObject(c) ? Object.fromEntries(Object.entries(c).filter(([k]) => !/^node(Offset|Move|Rotate)\d{0,2}$/.test(k))) : j === typeCol ? r.slotType : j === defCol ? r.part : j === allowCol && Array.isArray(c) ? [r.slotType] : c));
  });
}

export interface TransplantResult {
  parts: Record<string, JbeamObject>;
  rootPart: string;
  rootSlotType: string;
  /** Original body node → the new car's node it now attaches to. */
  attached: Record<string, string>;
  warnings: string[];
  /** Held only as its own car held it: nothing on the body carries more than it did there. */
  asInGame?: boolean;
}

/**
 * How far points spread out of their best-fitting plane (m): the root of the covariance's smallest
 * eigenvalue. Meshes on groups under FLAT failed to load in the game ("VY node not found"); the
 * ones that loaded were about 5 cm or more.
 */
export function thickness(points: readonly V3[]): number {
  if (points.length < 4) return 0;
  const c = [0, 1, 2].map((k) => points.reduce((s, p) => s + p[k]!, 0) / points.length);
  const m = [0, 1, 2].map((a) => [0, 1, 2].map((b) => points.reduce((s, p) => s + (p[a]! - c[a]!) * (p[b]! - c[b]!), 0) / points.length));
  const off = m[0]![1]! ** 2 + m[0]![2]! ** 2 + m[1]![2]! ** 2;
  const q = (m[0]![0]! + m[1]![1]! + m[2]![2]!) / 3;
  const p = Math.sqrt(((m[0]![0]! - q) ** 2 + (m[1]![1]! - q) ** 2 + (m[2]![2]! - q) ** 2 + 2 * off) / 6);
  if (p < 1e-12) return Math.sqrt(Math.max(0, q));
  const b = m.map((row, i) => row.map((v, j) => (v - (i === j ? q : 0)) / p));
  const det = b[0]![0]! * (b[1]![1]! * b[2]![2]! - b[1]![2]! * b[2]![1]!) - b[0]![1]! * (b[1]![0]! * b[2]![2]! - b[1]![2]! * b[2]![0]!) + b[0]![2]! * (b[1]![0]! * b[2]![1]! - b[1]![1]! * b[2]![0]!);
  const phi = Math.acos(Math.max(-1, Math.min(1, det / 2))) / 3;
  return Math.sqrt(Math.max(0, q + 2 * p * Math.cos(phi + (2 * Math.PI) / 3)));
}

const FLAT = 0.025;

/**
 * Do the points lie along one line, near enough? Their widest reach across the line through the
 * two farthest apart, under a fifth of its length. The Lansdale's panhard rod kept three nodes,
 * two of them 16 cm apart at one end of 1.3 m: the game found nothing to turn the mesh about
 * ("VY node not found").
 */
export function slender(points: readonly V3[]): boolean {
  if (points.length < 3) return true;
  let a = points[0]!;
  let b = points[1]!;
  let far = 0;
  for (const p of points)
    for (const q of points) {
      const d = dist2(p, q);
      if (d > far) {
        far = d;
        a = p;
        b = q;
      }
    }
  const length = Math.sqrt(far);
  if (length < 1e-6) return true;
  const u = [(b[0] - a[0]) / length, (b[1] - a[1]) / length, (b[2] - a[2]) / length];
  let wide = 0;
  for (const p of points) {
    const v = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
    const along = v[0]! * u[0]! + v[1]! * u[1]! + v[2]! * u[2]!;
    wide = Math.max(wide, Math.sqrt(Math.max(0, v[0]! ** 2 + v[1]! ** 2 + v[2]! ** 2 - along ** 2)));
  }
  return wide < Math.max(2 * FLAT, 0.2 * length);
}

/** A set's attachment point this close to a body node takes that node; farther, it's bolted on. */
const MOUNT_SNAP = 0.05;
/** The softest bolt given to a node the old body also held (N/m). */
const HELD_MIN_SPRING = 400_000;
const MOUNT_LINKS = 3;
const MOUNT_MIN_KG = 2;
const MOUNT_RIGID_KG = 5;
/** ω·Δt a bolted-on point is sized for: well inside the limit (the game's cars' median is 1.3). */
const MOUNT_RATIO = 1.5;
/** ω·Δt a set's own node may reach before it is given weight: a plain 2000 Hz solver fails from 2. */
const PLAIN_LIMIT = 1.9;
/**
 * What a bolt onto a car of the game's is: as stiff as that car's own beams are (1-4 MN/m). Three times that, and its light
 * points had to be given 200 kg under an engine, 740 under a whole running gear, to stay steady; three of these to a point
 * give half a millimetre under half a tonne.
 */
export const GAME_BOLT = 2_000_000;
const MOUNT = { beamSpring: 6_000_000, beamDamp: 150, beamDeform: 120_000, beamStrength: 400_000 };

/**
 * How stiffly a torsion bar holds each of its four points (N/m per N·m/rad of spring): it twists about the line
 * from the second to the third, so a point on a short lever is pushed back the harder, and the two on the line take
 * what the outer ones push with.
 */
export function barHold(p1: V3, p2: V3, p3: V3, p4: V3): [number, number, number, number] | null {
  const axis = [0, 1, 2].map((k) => p3[k]! - p2[k]!);
  const len2 = axis.reduce((s, v) => s + v * v, 0);
  if (len2 < 1e-8) return null;
  // How far the angle turns per metre each outer point moves, and how far along the line it stands.
  const turn = (p: V3) => {
    const e = [0, 1, 2].map((k) => p[k]! - p2[k]!);
    const t = e.reduce((s, v, k) => s + v * axis[k]!, 0) / len2;
    const out = e.map((v, k) => v - t * axis[k]!);
    const r2 = out.reduce((s, v) => s + v * v, 0);
    const len = Math.sqrt(len2);
    if (r2 < 1e-6) return null;
    return { t, g: [0, 1, 2].map((k) => (axis[(k + 1) % 3]! * out[(k + 2) % 3]! - axis[(k + 2) % 3]! * out[(k + 1) % 3]!) / (len * r2)) };
  };
  const [a, b] = [turn(p1), turn(p4)];
  if (!a || !b) return null;
  const size = (g: number[]) => g.reduce((s, v) => s + v * v, 0);
  return [size(a.g), size(a.g.map((v, k) => -(1 - a.t) * v + (1 - b.t) * b.g[k]!)), size(a.g.map((v, k) => -a.t * v + b.t * b.g[k]!)), size(b.g)];
}

/**
 * Torsion bars between points the track change brought nearer the line they twist about: the bar is eased by the lever
 * arm squared, so the point feels what it did. The Bolide's rear arm narrowed by 10 cm had its anti-roll link on a
 * 7 cm lever instead of 12: three times as stiff there, past what the game's steps hold, and the link snapped at spawn.
 */
function easedBars(table: JbeamValue, before: ReadonlyMap<string, V3>, after: ReadonlyMap<string, V3>): JbeamValue {
  if (!Array.isArray(table)) return table;
  const lever = (at: ReadonlyMap<string, V3>, id: string, a: string, b: string): number | null => {
    const [p, u, v] = [at.get(id), at.get(a), at.get(b)];
    if (!p || !u || !v) return null;
    const [d, e] = [[0, 1, 2].map((k) => v[k]! - u[k]!), [0, 1, 2].map((k) => p[k]! - u[k]!)];
    const len = Math.hypot(...d);
    return len < 1e-6 ? null : Math.hypot(d[1]! * e[2]! - d[2]! * e[1]!, d[2]! * e[0]! - d[0]! * e[2]!, d[0]! * e[1]! - d[1]! * e[0]!) / len;
  };
  let running: JbeamObject = {};
  return table.map((row, i) => {
    if (isJbeamObject(row)) running = { ...running, ...row };
    if (i === 0 || !Array.isArray(row)) return row;
    const ids = row.slice(0, 4);
    if (!ids.every((x): x is string => typeof x === 'string') || ids.length < 4) return row;
    const ratios = [ids[0]!, ids[3]!].flatMap((id) => {
      const [was, now] = [lever(before, id, ids[1]!, ids[2]!), lever(after, id, ids[1]!, ids[2]!)];
      return was && now !== null && was > 1e-3 ? [now / was] : [];
    });
    const by = Math.round(Math.min(1, ...ratios) ** 2 * 1000) / 1000;
    if (by > 0.97) return row;
    const own = isJbeamObject(row[4]) ? row[4] : {};
    const eased: JbeamObject = { ...own };
    for (const k of ['spring', 'damp']) {
      const v = own[k] ?? running[k];
      if (typeof v === 'number') eased[k] = Math.round(v * by * 1e4) / 1e4;
      else if (typeof v === 'string' && v.startsWith('$')) eased[k] = `$=(${v.replace(/^\$=/, '')})*${by}`;
    }
    return [...ids, eased, ...row.slice(isJbeamObject(row[4]) ? 5 : 4)];
  });
}

/**
 * Points another set hangs on that this one hasn't got, put where they were and bolted to the body: the 200BX's
 * engine sits on its front suspension's subframe, and with a Bolide's front end in there's no subframe to sit on.
 */
export function standIns(root: JbeamObject, points: readonly { id: string; pos: V3; /** What pulls on it. */ spring: number }[], target: readonly { id: string; pos: V3; weight?: number; structural?: boolean; loose?: boolean }[], bolt = MOUNT.beamSpring): void {
  const holds = target.filter((t) => t.structural !== false && !t.loose && (t.weight === undefined || Math.sqrt(MOUNT.beamSpring / t.weight) * STABILITY_DT <= MOUNT_RATIO));
  const nodes: JbeamValue[][] = [];
  const beams: JbeamValue[][] = [];
  for (const p of points) {
    const ranked = holds.map((t) => ({ id: t.id, pos: t.pos, d: dist2(p.pos, t.pos) })).sort((a, b) => a.d - b.d);
    const links = mountsHolding(p.pos, ranked, MOUNT_LINKS, MOUNT_LINKS + 1);
    if (!links.length) continue;
    const load = p.spring + links.length * bolt;
    nodes.push([p.id, ...p.pos, { nodeWeight: Math.max(MOUNT_MIN_KG, Math.ceil(load * (STABILITY_DT / MOUNT_RATIO) ** 2 * 10) / 10), collision: false, selfCollision: false, group: '' }]);
    for (const t of links) beams.push([p.id, t.id]);
  }
  if (!nodes.length) return;
  root.nodes = [...(Array.isArray(root.nodes) ? root.nodes : [['id', 'posX', 'posY', 'posZ']]), ...nodes];
  root.beams = [...(Array.isArray(root.beams) ? root.beams : [['id1:', 'id2:']]), { ...MOUNT, beamSpring: bolt, beamType: '|NORMAL', breakGroup: '', deformGroup: '', optional: false }, ...beams];
}

/** Distance from p to the plane through a, b and c (∞ when they're in a line). */
export function planeDistance(p: V3, a: V3, b: V3, c: V3): number {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
  const len = Math.hypot(n[0]!, n[1]!, n[2]!);
  if (len < 1e-9) return Infinity;
  return Math.abs(n[0]! * (p[0] - a[0]) + n[1]! * (p[1] - a[1]) + n[2]! * (p[2] - a[2])) / len;
}

const dist2 = (a: V3, b: V3) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** A nodeOffset component moved by `d`: numbers add; variables and expressions get "+ d" in the game's expression form. */
export function shiftOffset(v: JbeamValue, d: number): JbeamValue {
  if (Math.abs(d) < 1e-9) return v;
  if (typeof v === 'number') return Math.round((v + d) * 1e6) / 1e6;
  if (typeof v === 'string' && v.startsWith('$=')) return `$=(${v.slice(2)}) + ${d}`;
  if (typeof v === 'string' && v.startsWith('$')) return `$=${v} + ${d}`;
  return v;
}

/** Slot rows' nodeOffset {x, y, z} (where child parts such as wheels sit) moved with the suspension. */
function shiftSlotOffsets(table: JbeamValue, offset: V3, /** Slot types only the set's own parts fit: their points are moved, not their slots. */ own: ReadonlySet<string>): JbeamValue {
  if (!Array.isArray(table)) return table;
  return table.map((row, i) => {
    if (i === 0 || !Array.isArray(row)) return row;
    if (row.some((c) => typeof c === 'string' ? own.has(c) : Array.isArray(c) && c.some((x) => typeof x === 'string' && own.has(x)))) return row;
    return row.map((cell) => {
      if (!isJbeamObject(cell) || !isJbeamObject(cell.nodeOffset)) return cell;
      const o = cell.nodeOffset;
      const moved: JbeamObject = { ...o };
      (['x', 'y', 'z'] as const).forEach((axis, k) => {
        if (o[axis] !== undefined) moved[axis] = shiftOffset(o[axis], offset[k]!);
      });
      return { ...cell, nodeOffset: moved };
    });
  });
}

/** Replace every string equal to a key of `map`, anywhere in the value. */
/**
 * Formulas that switch on one of the original car's component flags ("$= $components.chassisStiffening
 * == true and 3.0 or 2.0", the Sunburst's rally arms): the mod declares no components, so the game
 * takes the "or" value. Written out as that value, so every reader of the mod sees the same number.
 */
/** Components the game's shared parts bring, there for every car: whether twin rear wheels run as one (its "dually type" part). */
const GAME_COMPONENTS = ['simplifiedDuallies'];
const COMPONENT_SWITCH = /^\$=\s*\$components\.(\w+)(?:\.\w+)*\s*(?:==\s*true|~=\s*nil)\s+and\s+(\S+)\s+or\s+(\S+)\s*$/;
export function bakeComponents(value: JbeamValue, has: ReadonlySet<string> = new Set()): JbeamValue {
  if (typeof value === 'string') {
    const m = COMPONENT_SWITCH.exec(value);
    if (!m || has.has(m[1]!)) return value;
    const n = Number(m[3]);
    const name = /^'([^']*)'$/.exec(m[3]!);
    return Number.isFinite(n) ? n : name ? name[1]! : value;
  }
  if (Array.isArray(value)) return value.map((v) => bakeComponents(v, has));
  if (isJbeamObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, bakeComponents(v, has)]));
  return value;
}

function renameStrings(value: JbeamValue, map: ReadonlyMap<string, string>): JbeamValue {
  if (typeof value === 'string') return map.get(value) ?? value;
  if (Array.isArray(value)) return value.map((v) => renameStrings(v, map));
  if (isJbeamObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, renameStrings(v, map)]));
  return value;
}

/**
 * Walks a section's strings: `sure` where the game itself says nodes go (columns and keys ending in
 * a colon: "id1:", "torqueReactionNodes:").
 */
function mapNodes(value: JbeamValue, fn: (text: string, sure: boolean) => string, sure = false): JbeamValue {
  if (typeof value === 'string') return fn(value, sure);
  if (Array.isArray(value)) {
    const header = Array.isArray(value[0]) && value[0].length > 0 && value[0].every((c) => typeof c === 'string') ? (value[0]) : null;
    return value.map((v, i) => (header && i > 0 && Array.isArray(v) ? v.map((c, j) => mapNodes(c, fn, sure || !!header[j]?.endsWith(':'))) : header && i === 0 ? v : mapNodes(v, fn, sure)));
  }
  if (isJbeamObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapNodes(v, fn, sure || k.endsWith(':'))]));
  return value;
}

/**
 * What else these parts name: powertrain devices, beams, break and deform groups. The Bastion has a
 * node and a shaft both called "driveshaft"; renamed as the node, the shaft's input was lost and the
 * car's own driveline with it.
 */
export function namedThings(parts: Readonly<Record<string, JbeamObject>>): Set<string> {
  const out = new Set<string>();
  const named = new Set(['name', 'breakGroup', 'deformGroup', 'deformGroups', 'electricsName', 'breakTriggerBeam', 'connectedWheel']);
  const walk = (v: JbeamValue | undefined) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (isJbeamObject(v))
      for (const [k, x] of Object.entries(v)) {
        if (named.has(k)) collectStrings(x, out);
        else walk(x);
      }
  };
  for (const body of Object.values(parts)) {
    for (const [section, v] of Object.entries(body)) if (section !== 'information') walk(v);
    for (const [section, cols] of [['powertrain', ['name', 'inputName']], ['props', ['func']]] as const) {
      const t = body[section];
      if (!Array.isArray(t) || !Array.isArray(t[0])) continue;
      const at = cols.map((c) => (t[0] as JbeamValue[]).indexOf(c)).filter((i) => i >= 0);
      for (const row of t.slice(1)) if (Array.isArray(row)) for (const i of at) if (typeof row[i] === 'string') out.add(row[i]);
    }
  }
  out.delete('');
  return out;
}

/**
 * The hub nodes the game's wheel parts state: front or rear, side, and the outer one doubled (fw1r,
 * fw1rr, rw1l, rw1ll). Not rw2r, rw3r and the like: those are a suspension's own (the Covet's trailing arms).
 */
const HUB_NODE = /^[fr]w1(?:l{1,2}|r{1,2})$/i;

export function transplantSuspension(given: TransplantInput): TransplantResult {
  // Component switches baked first: the weights below read the numbers (a formula read as 25 kg
  // gave a 2 kg node mounts stiff enough to throw it off at spawn).
  // The set's own components come along (the Percheron's tyres say whether its twin wheels are one); the rest of its car's don't.
  const has = new Set([...GAME_COMPONENTS, ...Object.values(given.parts).flatMap((p) => (isJbeamObject(p.components) ? Object.keys(p.components) : []))]);
  const input: TransplantInput = { ...given, parts: Object.fromEntries(Object.entries(given.parts).map(([n, p]) => [n, bakeComponents(p, has) as JbeamObject])) };
  const warnings: string[] = [];
  const partNames = new Map(Object.keys(input.parts).map((n) => [n, `${input.partPrefix}${n}`]));
  const slotTypes = new Map<string, string>();
  for (const body of Object.values(input.parts)) for (const st of slotTypesOf(body)) if (input.ownWheels || !GAME_WHEEL_SLOT.test(st)) slotTypes.set(st, `${input.partPrefix}${st}`);
  // Parts and slot types: one map (slot types often equal part names).
  const names = new Map([...slotTypes, ...partNames]);

  const nodeIds = new Map<string, string>();
  const things = namedThings(input.parts);
  /** A point by its name here. One named by a formula ("$=$prefix..'rff1ll'" on the Percheron's twin fenders) is worked out with this set's prefix before it. */
  const nodeHere = (t: string): string => {
    const named = nodeIds.get(t);
    const tail = named === undefined ? /^\$=\s*(\$[A-Za-z_]\w*\s*\.\.\s*'(\w+)')\s*$/.exec(t) : null;
    return named ?? (tail && [...nodeIds].some(([from, to]) => from.length > tail[2]!.length && from.endsWith(tail[2]!) && to === `${input.nodePrefix}${from}`) ? `$='${input.nodePrefix}'..${tail[1]}` : t);
  };
  const renameNodes = (v: JbeamValue) => mapNodes(v, (t, sure) => (sure || !things.has(t) ? nodeHere(t) : t));
  /** The strings of a section that can be nodes, into `into`. */
  const collectNodes = (v: JbeamValue | undefined, into: Set<string>) => {
    if (v !== undefined) mapNodes(v, (t, sure) => (sure || !things.has(t) ? (into.add(t), t) : t));
  };
  /**
   * What a slot tells the part in it (a lamp's bulb: "$nodeRef": "2rfr1ll", "$posX": 1.175): the
   * nodes by their names here, and its place in the car, moved with the set.
   */
  const placeVars = new Map<string, number>();
  for (const p of Object.values(input.parts)) {
    if (!Array.isArray(p.props)) continue;
    for (const row of p.props) {
      const last = Array.isArray(row) ? row[row.length - 1] : undefined;
      const at = isJbeamObject(last) && isJbeamObject(last.baseTranslationGlobal) ? last.baseTranslationGlobal : {};
      (['x', 'y', 'z'] as const).forEach((axis, k) => typeof at[axis] === 'string' && at[axis].startsWith('$') && placeVars.set(at[axis], k));
    }
  }
  const withSlotVariables = (table: JbeamValue): JbeamValue =>
    !Array.isArray(table)
      ? table
      : table.map((row, i) => {
          const last = Array.isArray(row) ? row[row.length - 1] : undefined;
          if (i === 0 || !Array.isArray(row) || !isJbeamObject(last) || !isJbeamObject(last.variables)) return row;
          const variables = Object.fromEntries(
            Object.entries(last.variables).map(([k, v]) => [k, typeof v === 'string' ? nodeHere(v) : placeVars.has(k) && typeof v === 'number' ? Math.round((v + input.offset[placeVars.get(k)!]!) * 1e6) / 1e6 : v]),
          );
          return [...row.slice(0, -1), { ...last, variables }];
        });
  /** A model's name in the mod; in a formula that picks one, each of those named. Undefined: none of them is in it. */
  const meshHere = (mesh: string): string | undefined => {
    if (!mesh.startsWith('$')) return input.meshNames[mesh];
    // One that isn't named there comes from a component, renamed with it.
    return namedMeshes(mesh).some((m) => input.meshNames[m] !== undefined) ? mesh.replace(/'([^']+)'|"([^"]+)"/g, (all, a?: string, b?: string) => (input.meshNames[a ?? b!] !== undefined ? `'${input.meshNames[a ?? b!]}'` : all)) : undefined;
  };
  const own = new Set<string>();
  // The hub nodes a wheel is built on (fw1r, fw1rr, rw1l…) keep their names when the set takes the
  // game's wheel parts: those parts state the same nodes again, by these names, to set the wheel's
  // offset. Renamed, an older car's set (the Covet's, the 200BX's) had two hubs a side, its arms on
  // one and the wheel between the two, and the wheel broke off at spawn.
  const takesWheelParts = !input.ownWheels && Object.values(input.parts).some((p) =>
    (['slots', 'slots2'] as const).some((key) => {
      const t = p[key];
      if (!Array.isArray(t) || !Array.isArray(t[0])) return false;
      const h = t[0].map(String);
      const col = h.includes('name') ? h.indexOf('name') : h.indexOf('type');
      return t.slice(1).some((row) => Array.isArray(row) && typeof row[col] === 'string' && /^wheel_[FR](?:_|$)/i.test(row[col]));
    }),
  );
  // Still on its own car: what that car had in no configuration of this one isn't made up here.
  const bolt = input.bolt ?? MOUNT.beamSpring;
  const home = input.home && !input.track && input.offset.every((x) => Math.abs(x) < 1e-6) ? input.home : undefined;
  // A point of its own car's body that this part states again, to move it (the 200BX's drift steering shifts the
  // rack's two): the same point, by its name. With one of each, nothing held the rack and the wheels turned in.
  const ofBody = new Set(home ? (input.allNodes ?? []).map((n) => n.id) : []);
  for (const body of Object.values(input.parts))
    for (const id of definedNodes(body).keys()) {
      own.add(id);
      if (takesWheelParts && HUB_NODE.test(id)) continue;
      nodeIds.set(id, ofBody.has(id) ? id : `${input.nodePrefix}${id}`);
    }
  for (const [id, to] of Object.entries(input.linkedNodes ?? {})) if (!nodeIds.has(id)) nodeIds.set(id, to);
  const groups = setGroups(input.parts);
  // Which of the set's nodes each group holds (option rows and a node's own row both count).
  const groupNodes = new Map<string, Set<string>>();
  for (const body of Object.values(input.parts)) {
    if (!Array.isArray(body.nodes)) continue;
    for (const r of readTable(body.nodes).records) {
      const g = r.options.group;
      const id = typeof r.values.id === 'string' ? r.values.id : '';
      for (const name of (Array.isArray(g) ? g : [g]).filter((x): x is string => typeof x === 'string' && x !== '')) {
        const set = groupNodes.get(name) ?? new Set<string>();
        set.add(id);
        groupNodes.set(name, set);
      }
    }
  }
  const keepGroup = (g: JbeamValue): JbeamValue => (typeof g === 'string' && input.fallbackGroup && !groups.has(g) ? input.fallbackGroup : g);
  const vars = variableDefaults(Object.values(input.parts));

  // Where each node ends up (car space): with the set, then with the meshes that ride on it (the
  // mean when several moved meshes share it, so a hub moved alone takes the arm's outer end with
  // it while the arm's inner pivot stays), or, with no mesh on it, out with the track like a hub.
  const nodeGroups = new Map<string, string[]>();
  for (const [g, ids] of groupNodes) for (const id of ids) nodeGroups.set(id, [...(nodeGroups.get(id) ?? []), g]);
  const byGroup = new Map<string, M[]>();
  for (const body of Object.values(input.parts)) {
    if (!Array.isArray(body.flexbodies)) continue;
    for (const row of body.flexbodies.slice(1)) {
      if (!Array.isArray(row) || typeof row[0] !== 'string' || !Array.isArray(row[1])) continue;
      const m = input.meshTransforms?.[row[0]];
      if (!m) continue;
      for (const g of row[1]) if (typeof g === 'string') byGroup.set(g, [...(byGroup.get(g) ?? []), m]);
    }
  }
  const round6 = (v: number) => Math.round(v * 1e6) / 1e6;
  const nodeAt = (id: string, base: V3): V3 => {
    const world = add(base, input.offset);
    const ms = [...new Set((nodeGroups.get(id) ?? []).flatMap((g) => byGroup.get(g) ?? []))];
    let at = world;
    if (ms.length) at = ms.map((m) => transformPoint(m, world)).reduce(add).map((v) => v / ms.length) as V3;
    else if (input.track) {
      const mv = trackMoves([{ key: id, min: world, max: world }], input.track)[0];
      if (mv) at = transformPoint(trackMatrix(mv), world);
    }
    return at.map(round6) as V3;
  };
  const worldAt = new Map<string, V3>();
  const baseAt = new Map<string, V3>();
  for (const body of Object.values(input.parts))
    for (const [id, pos] of definedNodes(body)) {
      if (worldAt.has(id)) continue;
      baseAt.set(id, pos);
      worldAt.set(id, nodeAt(id, pos));
    }
  // A node the game welds to another by a coupler (the pickup's knuckle to its arms) rides with it: moved
  // apart by the track, one with the hub and one with the stretched arm, the weld never closes, the knuckle
  // swings free and the car sits on its bump stops. The tagged end keeps its offset from the coupler node.
  {
    const couplers: { id: string; tag: string; radius: number }[] = [];
    const tagged = new Map<string, string[]>();
    for (const body of Object.values(input.parts)) {
      if (!Array.isArray(body.nodes)) continue;
      for (const r of readTable(body.nodes).records) {
        const id = typeof r.values.id === 'string' ? r.values.id : '';
        if (!id) continue;
        const { couplerTag, tag, couplerRadius } = r.options;
        if (typeof couplerTag === 'string' && couplerTag) couplers.push({ id, tag: couplerTag, radius: Math.max(coordinate(couplerRadius ?? 0.01, vars), 0.002) });
        if (typeof tag === 'string' && tag) tagged.set(tag, [...(tagged.get(tag) ?? []), id]);
      }
    }
    for (const c of couplers) {
      const from = baseAt.get(c.id);
      const to = worldAt.get(c.id);
      if (!from || !to) continue;
      for (const other of tagged.get(c.tag) ?? []) {
        const b = baseAt.get(other);
        if (!b || other === c.id || Math.hypot(b[0] - from[0], b[1] - from[1], b[2] - from[2]) > c.radius) continue;
        worldAt.set(other, [0, 1, 2].map((i) => round6(to[i]! + b[i]! - from[i]!)) as V3);
      }
    }
  }
  // The same, in the set's own coordinates (what the mounts and the flatness checks below work in).
  const setPositions = new Map([...worldAt].map(([id, p]) => [id, [p[0] - input.offset[0], p[1] - input.offset[1], p[2] - input.offset[2]] as V3]));
  // The wheels sit by their slots' offsets (x mirrored per side by the game): out with the track.
  const slotShift: V3 = [round6(input.offset[0] + (input.track?.d ?? 0)), input.offset[1], input.offset[2]];

  // How much spring the set's beams put on each node it doesn't define: hydros and torsion bars too
  // (the Burnside's steering hydro pushes on its steering box points, and a light point flew off).
  // The springs each of the set's own nodes already carries, from the set's own beams.
  const ownSpring = new Map<string, number>();
  const anchorSpring = new Map<string, number>();
  for (const body of Object.values(input.parts)) for (const section of ['beams', 'hydros', 'torsionbars'] as const) {
    if (!Array.isArray(body[section])) continue;
    try {
      for (const r of readTable(body[section]).records) {
        if (section === 'torsionbars') {
          // A twisting spring holds all four of its points, by how long a lever each is on: the Bolide's rear arms
          // push on its frame points harder than some of its beams do.
          const ids = ['id1:', 'id2:', 'id3:', 'id4:'].map((c) => r.values[c]);
          const at = ids.map((id) => {
            if (typeof id !== 'string') return undefined;
            const frame = input.anchors[id];
            return worldAt.get(id) ?? (frame && add(frame, input.offset));
          });
          const spring = coordinate(r.options.spring ?? 0, vars);
          const hold = spring > 0 && at.every((p) => p !== undefined) ? barHold(at[0]!, at[1]!, at[2]!, at[3]!) : null;
          hold?.forEach((h, i) => {
            const id = ids[i] as string;
            if (!own.has(id)) anchorSpring.set(id, (anchorSpring.get(id) ?? 0) + spring * h);
          });
          continue;
        }
        const k = coordinate(r.options.beamSpring ?? 4_300_000, vars);
        if (!(k > 0)) continue;
        for (const end of [r.values['id1:'], r.values['id2:']]) {
          if (typeof end !== 'string') continue;
          const sums = own.has(end) ? ownSpring : anchorSpring;
          sums.set(end, (sums.get(end) ?? 0) + k);
        }
      }
    } catch {
      // not a table: nothing to count
    }
  }
  // Points something twists or slides on (a torsion-hydro steering box, rails): on their own car
  // they're part of a rigid frame, so here they get a stiffer mount (the Burnside's steering box
  // points spun off three bolts).
  const rigid = new Set<string>();
  for (const body of Object.values(input.parts))
    for (const section of ['torsionHydros', 'torsionbars', 'rails', 'slidenodes'] as const) {
      const refs = new Set<string>();
      collectStrings(body[section], refs);
      for (const r of refs) if (!own.has(r)) rigid.add(r);
    }

  // A frame point that slides on one of the set's rails (a long-travel coilover's top, held by its
  // body) goes wherever the track change or the user's own move took that rail. Left behind, the
  // desert truck's towers sat 17 cm beside their coilovers; the game puts such a node on its rail
  // at spawn, and the bolts broke before the car had moved.
  const railShift = new Map<string, V3>();
  for (const body of Object.values(input.parts)) {
    if (!Array.isArray(body.slidenodes)) continue;
    for (const r of readTable(body.slidenodes).records) {
      const id = r.values['id:'];
      const name = r.values.railName;
      if (typeof id !== 'string' || typeof name !== 'string' || own.has(id) || railShift.has(id)) continue;
      const rail = Object.values(input.parts).map((p) => (isJbeamObject(p.rails) ? p.rails[name] : undefined)).find(isJbeamObject);
      const links = (Array.isArray(rail?.['links:']) ? rail['links:'] : []).filter((n): n is string => typeof n === 'string' && worldAt.has(n));
      if (!links.length) continue;
      const by = links.map((n) => [0, 1, 2].map((k) => worldAt.get(n)![k]! - baseAt.get(n)![k]! - input.offset[k]!) as V3).reduce(add);
      railShift.set(id, by.map((v) => round6(v / links.length)) as V3);
    }
  }

  // The original car's body nodes → the new car's nearest node that can take them. When none is
  // close, the point stays where the set needs it, as a node of its own bolted to the nearest body
  // nodes: snapping the Autobello's front crossmember points 20-30 cm onto the two nearest body
  // nodes collapsed the arms' pivots onto each other and the car came apart.
  // A point of the old car's frame: not the set's own, and not another fitted set's.
  const onFrame = (id: JbeamValue | undefined): id is string => typeof id === 'string' && !own.has(id) && !input.linkedNodes?.[id] && input.anchors[id] !== undefined;
  // A prop hung wholly on the old car's frame belongs to that car's cabin, not to the set: a
  // transaxle's clutch pedal sits on three floor nodes by the driver's feet, 1.7 m from the gearbox
  // in a rear-engined car. Brought along, the pedal and its three points stood out in front of the
  // new car's bumper, and the points broke loose at spawn. Such props are left out.
  // On its own car (a copy of it) those points are still there, and its drive shaft hangs on them.
  const stillThere = (id: string) => (input.allNodes ?? input.target).some((n) => n.id === id && Math.hypot(...([0, 1, 2] as const).map((k) => n.pos[k] - input.anchors[id]![k] - input.offset[k])) < 0.01);
  const propOnFrame = (header: readonly string[], row: readonly JbeamValue[]) => {
    const ids = ['idRef:', 'idX:', 'idY:'].map((c) => (header.includes(c) ? row[header.indexOf(c)] : undefined));
    return ids.every(onFrame);
  };
  const propAsItWas = (header: readonly string[], row: readonly JbeamValue[]) => propOnFrame(header, row) && ['idRef:', 'idX:', 'idY:'].every((c) => stillThere(row[header.indexOf(c)] as string));
  // The frame points the set really uses: only those become mounting points.
  const used = new Set<string>();
  for (const body of Object.values(input.parts))
    for (const [section, v] of Object.entries(body)) {
      if (['information', 'slotType', 'slots', 'slots2', 'flexbodies', 'variables', 'nodes'].includes(section)) continue;
      if (section === 'props' && Array.isArray(v) && Array.isArray(v[0])) {
        const header = v[0].map(String);
        collectNodes([v[0], ...v.slice(1).filter((row) => !Array.isArray(row) || !propOnFrame(header, row))], used);
      } else collectNodes(v, used);
    }

  // How many bolts each body node already carries: the next point looks a little further for a
  // node less loaded. The Autobello's transaxle put seven of its points on one light engine-bay
  // node, and that node's own beams broke at spawn.
  const bolted = new Map<string, number>();
  const spread = (d: number, id: string) => d * (1 + 0.5 * (bolted.get(id) ?? 0)) ** 2;
  const took = (ids: readonly string[]) => {
    for (const id of ids) bolted.set(id, (bolted.get(id) ?? 0) + 1);
  };
  // Points only "optional" beams reach (the pickup's exhaust hangs from two crossmembers the long
  // frames have): the game leaves such a beam out where the point isn't, and so does the new car,
  // unless it has a node right there.
  const needed = new Set<string>();
  for (const body of Object.values(input.parts))
    for (const [section, v] of Object.entries(body)) {
      if (['information', 'slotType', 'slots', 'slots2', 'flexbodies', 'variables', 'nodes'].includes(section)) continue;
      if (section !== 'beams' || !Array.isArray(v)) collectNodes(v, needed);
      else for (const row of v.slice(1)) if (Array.isArray(row) && !row.some((c) => isJbeamObject(c) && c.optional === true)) collectStrings(row.slice(0, 2), needed);
    }
  const without = new Set(home?.without ?? []);
  const left = new Set<string>();
  const attached: Record<string, string> = {};
  const extra: [string, V3, number?][] = [];
  const mounts: [string, string][] = [];
  for (const [id, pos] of Object.entries(input.anchors)) {
    if (!used.has(id)) continue;
    // A node these parts define is theirs, not the original car's: an anchor list made from other
    // parts of the set (its options) names the engine block's own nodes, and attaching those gave
    // them the names of body nodes.
    if (input.linkedNodes?.[id] || own.has(id)) continue;
    // A hub node the wheel part will bring is no part of the old body: made into a mounting point, it
    // sat at the wheel part's own coordinates (by the car's middle) with the arms beamed to it.
    // On its own car the hubs are there by these names, whichever set they're with (the Scintilla's half shafts come with its gearbox).
    if ((takesWheelParts || home) && HUB_NODE.test(id)) continue;
    const at = add(add(pos, input.offset), railShift.get(id) ?? [0, 0, 0]);
    // A light node under stiff beams shakes the car apart: the Barstow gearbox's 20 MN/m beam to its
    // own exhaust landed on the Autobello's 0.4 kg exhaust node. Such nodes are passed over.
    const k = anchorSpring.get(id) ?? 0;
    const carries = (t: { weight?: number }) => t.weight === undefined || Math.sqrt(k / t.weight) * STABILITY_DT <= STABILITY_OK;
    // The point itself, on a copy of the car it's from: the game runs these springs on that node, light
    // or not. Passed over, the Scintilla's suspensions brought 40 stand-ins each, 540 kg in all.
    const itself = (input.allNodes ?? input.target).find((t) => t.id === id && dist2(at, t.pos) < 1e-6);
    let best: { id: string; d: number } | null = itself ? { id, d: 0 } : null;
    for (const t of itself ? [] : input.target) {
      if (!carries(t)) continue;
      const d = dist2(at, t.pos);
      if (!best || d < best.d) best = { id: t.id, d };
    }
    if (!best)
      for (const t of input.target) {
        const d = dist2(at, t.pos);
        if (!best || d < best.d) best = { id: t.id, d };
      }
    if (best && best.d <= MOUNT_SNAP ** 2) {
      attached[id] = best.id;
      nodeIds.set(id, best.id);
    } else if (best && (!needed.has(id) || without.has(id))) {
      left.add(id);
    } else if (best) {
      const kept = `${input.nodePrefix}${id}`;
      nodeIds.set(id, kept);
      // Bolted to the body's structure only (a gearbox's points went onto the engine's 1 kg exhaust
      // nodes, and the exhaust fell off), and to nodes heavy enough for the bolt.
      const holds = (t: { weight?: number; structural?: boolean; loose?: boolean }) => t.structural !== false && !t.loose && (t.weight === undefined || Math.sqrt(MOUNT.beamSpring / t.weight) * STABILITY_DT <= MOUNT_RATIO);
      const ranked = input.target
        .filter(holds)
        .map((t) => ({ id: t.id, pos: t.pos, d: spread(dist2(at, t.pos), t.id) }))
        .sort((a, b) => a.d - b.d);
      // Three bolts in one plane with the point don't hold it across that plane: more are added
      // until it is held every way (the Vivace's strut-tower points, bolted to three body nodes
      // nearly in line, sat 30-46 mm out at rest). A point something twists always gets a fourth.
      const near = mountsHolding(at, ranked, MOUNT_LINKS, rigid.has(id) ? MOUNT_LINKS + 1 : 0);
      const links = near.length ? near : [best];
      took(links.map((t) => t.id));
      for (const t of links) mounts.push([kept, t.id]);
      // Heavy enough for the set's own beams on it and the mount, inside the stability limit.
      const load = k + links.length * bolt;
      extra.push([kept, at, Math.max(rigid.has(id) ? MOUNT_RIGID_KG : MOUNT_MIN_KG, Math.ceil(load * (STABILITY_DT / MOUNT_RATIO) ** 2 * 10) / 10)]);
      attached[id] = links[0]!.id;
      if (best.d > 0.3 ** 2) warnings.push(`${id} is ${Math.sqrt(best.d).toFixed(2)} m from the body's nearest node (${best.id}): check the fit or the body's structure there.`);
    } else {
      // No body structure yet: keep the attachment point as a node of the suspension.
      nodeIds.set(id, `${input.nodePrefix}${id}`);
      extra.push([`${input.nodePrefix}${id}`, at]);
    }
  }
  // The nodes that carry a wheel: every one of the set's with a beam straight to a hub node.
  const hubCarriers = new Set<string>();
  for (const body of Object.values(input.parts)) {
    if (!Array.isArray(body.beams)) continue;
    for (const row of body.beams) {
      if (!Array.isArray(row) || typeof row[0] !== 'string' || typeof row[1] !== 'string') continue;
      if (HUB_NODE.test(row[0])) hubCarriers.add(row[1]);
      if (HUB_NODE.test(row[1])) hubCarriers.add(row[0]);
    }
  }
  // The set's nodes beamed to another fitted set's (a gearbox's mount node to the engine block):
  // how many such beams each has.
  const loose = new Set(input.target.filter((t) => t.structural === false).map((t) => t.id));
  const ofOtherSet = (id: string) => !own.has(id) && (!!input.linkedNodes?.[id] || (attached[id] !== undefined && loose.has(attached[id])));
  const onOtherSet = new Map<string, number>();
  for (const body of Object.values(input.parts)) {
    if (!Array.isArray(body.beams)) continue;
    for (const row of body.beams) {
      if (!Array.isArray(row) || typeof row[0] !== 'string' || typeof row[1] !== 'string') continue;
      for (const [x, y] of [[row[0], row[1]], [row[1], row[0]]] as const) if (own.has(x) && ofOtherSet(y)) onOtherSet.set(x, (onOtherSet.get(x) ?? 0) + 1);
    }
  }
  // Nodes the old body also held: bolted to the new one, with springs their weight can carry.
  const heldMounts: { node: string; to: string[]; spring: number }[] = [];
  const there = new Set((input.allNodes ?? input.target).map((t) => t.id));
  // A hub the game's wheel brings keeps its name, whether or not the set states it as well.
  const hubHere = (id: string) => takesWheelParts && HUB_NODE.test(id);
  const placeOf = (id: string) => (hubHere(id) ? id : own.has(id) ? (nodeIds.get(id) ?? id) : there.has(id) ? id : input.linkedNodes?.[id]);
  const joints = (home?.joints ?? []).flatMap(({ node, to, options }): JbeamValue[][] => {
    const [a, b] = [own.has(node) || hubHere(node) ? placeOf(node) : undefined, placeOf(to)];
    return a && b && a !== b ? [[a, b, ...(options ? [{ ...options }] : [])]] : [];
  });
  const faces = (rows: HomeRows): JbeamValue[][] =>
    (rows ?? []).flatMap(({ ids, options }) => {
      const at = ids.map(placeOf);
      return at.every((id) => id !== undefined) ? [[...(at), ...(options ? [{ ...options }] : [])]] : [];
    });
  const homeTables = { triangles: faces(home?.tris), torsionbars: faces(home?.bars) };
  const jointed = new Set((home?.joints ?? []).map((j) => j.node));
  const stillHeld = new Set(joints.map((j) => j[0]));
  const weights = new Map<string, number>();
  for (const body of Object.values(input.parts)) for (const [id, w] of definedWeights(body, vars)) if (!weights.has(id)) weights.set(id, w);
  for (const id of input.held ?? []) {
    const at = setPositions.get(id);
    if (!at || !own.has(id)) continue;
    // Its own car's beams hold it, or this configuration of it held it by none. Bolts only where what held it has been taken away.
    if (home && (!jointed.has(id) || stillHeld.has(nodeIds.get(id) ?? id))) continue;
    // Never a hub, nor the carrier it turns in (any node beamed straight to a hub node): what the old
    // car had on those was a bump stop, a sway bar or a half-shaft, and a bolt to the body locks the
    // wheel's travel until something breaks (the Covet's rear hubs were bolted solid).
    if (HUB_NODE.test(id) || hubCarriers.has(id)) continue;
    // Nor a node that is part of the engine and gearbox block (a gearbox's mount node, beamed to
    // every corner of the engine): what held it on its own car was the engine, and the engine is
    // here. Bolted to the body as well, the whole drive line hung from that one bolt on top of its
    // rubber mounts, and the bolt broke at spawn.
    if ((onOtherSet.get(id) ?? 0) >= 3) continue;
    const p = add(at, input.offset);
    // Not to a point barely held itself: the D-Series' axle had two bolts on the 200BX's flimsy floor points, torn off at spawn.
    const firm = input.target.filter((t) => t.structural !== false && !t.loose);
    const ranked = (firm.length ? firm : input.target.filter((t) => t.structural !== false))
      .map((t) => ({ id: t.id, pos: t.pos, d: spread(dist2(p, t.pos), t.id) }))
      .sort((a, b) => a.d - b.d);
    const near = mountsHolding(p, ranked, MOUNT_LINKS);
    const to = near.map((t) => t.id);
    if (!to.length) continue;
    took(to);
    const w = weights.get(id) ?? 25;
    // What its weight can carry less what the set's own beams already put on it: a subframe node
    // on a 26 MN/m lower arm, given four full bolts as well, shook until the arm broke at spawn
    // (the Bastion's, the ETK I's, the Vivace's). Never less than a bolt that still holds it.
    const room = w * (MOUNT_RATIO / STABILITY_DT) ** 2 - (ownSpring.get(id) ?? 0);
    const spring = Math.round(Math.min(bolt, Math.max(HELD_MIN_SPRING, room / to.length)));
    heldMounts.push({ node: nodeIds.get(id) ?? id, to, spring });
  }
  if (extra.length && !mounts.length) warnings.push(`The body has no structure yet, so ${extra.length} attachment points were kept on the suspension. Generate the body, then export again.`);

  // The rails the set brings. A node that slid on a rail of the old car's (the Covet's middle
  // engine mount rides a rail across its front subframe) has none to slide on here: the game
  // wrenched it away at spawn and the mount and its bolts broke. It stays a plain mounted node.
  const rails = new Set<string>(home?.rails);
  for (const body of Object.values(input.parts)) if (isJbeamObject(body.rails)) for (const rail of Object.keys(body.rails)) rails.add(rail);

  // The old car's points the set hangs on stay where they were: the arms twist about those.
  const held = Object.entries(input.anchors).filter(([id]) => !own.has(id));
  const before = new Map([...held, ...baseAt]);
  const after = new Map([...held.map(([id, p]) => [id, add(p, input.offset)] as const), ...worldAt]);

  const ownSlots = new Set(slotTypes.values());
  const out: Record<string, JbeamObject> = {};
  for (const [name, body] of Object.entries(input.parts)) {
    const part: JbeamObject = {};
    for (const [section, value] of Object.entries(body)) {
      if (section === 'information') part[section] = value;
      // A part that fits several slots (one intake for three engines) keeps fitting each of them.
      else if (section === 'slotType') part[section] = typeof value === 'string' ? (slotTypes.get(value) ?? value) : Array.isArray(value) ? value.map((v) => (typeof v === 'string' ? (slotTypes.get(v) ?? v) : v)) : value;
      else if (section === 'slots' || section === 'slots2') part[section] = shiftSlotOffsets(withSlotVariables(renameStrings(rewriteSlots(value, input.slotRewrites ?? {}), names)), slotShift, ownSlots);
      else if (section === 'nodes' && Array.isArray(value)) {
        part[section] = value.map((row, i) => {
          if (i === 0 || !Array.isArray(row) || typeof row[0] !== 'string') return row;
          const [id, x, y, z, ...rest] = row;
          let moved: JbeamValue[];
          if (typeof x === 'number' && typeof y === 'number' && typeof z === 'number') {
            // A part may state a node again elsewhere (the split wheel puts the hub's axle end 6 cm further out): moved as the node moves, not put on the first.
            const [base, at] = [baseAt.get(id), worldAt.get(id)];
            moved = base && at ? ([x, y, z].map((v, k) => (v === base[k] ? at[k]! : round6(at[k]! + v - base[k]!)))) : add([x, y, z], input.offset);
          }
          else {
            // Formula positions move too ("$=… + d"), by what the node moves at its worked-out position.
            const [base, at] = [baseAt.get(id), worldAt.get(id)];
            moved = [x!, y!, z!].map((v, k) => shiftOffset(v, base && at ? round6(at[k]! - base[k]!) : input.offset[k]!));
          }
          return [nodeIds.get(id) ?? id, ...moved, ...rest] as JbeamValue[];
        });
      } else if (section === 'flexbodies' && Array.isArray(value)) {
        part[section] = value
          .filter((row, i) => i === 0 || !Array.isArray(row) || typeof row[0] !== 'string' || meshHere(row[0]) !== undefined)
          .map((row, i) => {
            if (i === 0 || !Array.isArray(row) || typeof row[0] !== 'string') return row;
            const [, bound, ...rest] = row;
            let regrouped = Array.isArray(bound) ? [...new Set(bound.map(keepGroup))] : bound;
            // A mesh needs nodes around it in three dimensions to sit right. On its own car an arm's
            // group also took the frame's mount nodes (the Autobello's tie rods take body node b2),
            // which stay behind: when the set's own nodes are fewer than three or lie flat, the mesh
            // also binds to the new car's body (where those mounts now are), or the game can't
            // place it and it stretches ("VY node not found").
            if (Array.isArray(regrouped) && input.fallbackGroup && !regrouped.includes(input.fallbackGroup)) {
              const held = new Set(regrouped.flatMap((g) => (typeof g === 'string' ? [...(groupNodes.get(g) ?? [])] : [])));
              const pts = [...held].flatMap((id) => (setPositions.has(id) ? [setPositions.get(id)!] : []));
              if (held.size < 3 || (pts.length >= 3 && slender(pts)) || (pts.length >= 4 && thickness(pts) < FLAT)) regrouped = [...regrouped, input.fallbackGroup];
            }
            // A mesh its row turns (a right hub is the left one, round the other way) has the move turned with it: made up for in "pos".
            const last = rest[rest.length - 1];
            const gain = isJbeamObject(last) ? turnedOffset(last, input.offset) : null;
            if (gain && isJbeamObject(last)) {
              const pos = isJbeamObject(last.pos) ? last.pos : {};
              rest[rest.length - 1] = { ...last, pos: Object.fromEntries((['x', 'y', 'z'] as const).map((k, j) => [k, shiftOffset(pos[k] ?? 0, round6(gain[j]!))])) };
            }
            return [meshHere(row[0])!, regrouped as JbeamValue, ...rest];
          });
      } else if (section === 'props' && Array.isArray(value) && Array.isArray(value[0])) {
        // Props move a mesh by name: renamed to the mesh as exported, or left out when it wasn't
        // ("Mesh 'bx_driveshaft' not found"). Lights (SPOTLIGHT, POINTLIGHT) have no mesh.
        const header = value[0].map(String);
        const meshCol = header.indexOf('mesh');
        const kept = value.filter((row, i) => i === 0 || !Array.isArray(row) || !propOnFrame(header, row) || propAsItWas(header, row));
        part[section] = (renameNodes(kept) as JbeamValue[]).map((row, i) => (Array.isArray(kept[i]) && propAsItWas(header, kept[i]) ? kept[i] : row))
          .filter((row, i) => i === 0 || meshCol < 0 || !Array.isArray(row) || typeof row[meshCol] !== 'string' || /^(SPOTLIGHT|POINTLIGHT)$/.test(row[meshCol]) || meshHere(row[meshCol]) !== undefined)
          .map((row, i) => (i === 0 || meshCol < 0 || !Array.isArray(row) || typeof row[meshCol] !== 'string' || !meshHere(row[meshCol]) ? row : row.map((c, j) => (j === meshCol ? meshHere(row[meshCol] as string)! : c))));
      } else if (section === 'slidenodes' && Array.isArray(value)) {
        const kept = (renameNodes(value) as JbeamValue[]).filter((row, i) => i === 0 || !Array.isArray(row) || typeof row[1] !== 'string' || rails.has(row[1]));
        if (kept.some((row, i) => i > 0 && Array.isArray(row))) part[section] = kept;
      } else if (section === 'variables' && Array.isArray(value)) {
        const header = Array.isArray(value[0]) ? value[0].map(String) : [];
        const col = header.indexOf('default');
        part[section] = value.map((row, i) => (i > 0 && Array.isArray(row) && typeof row[0] === 'string' && col >= 0 && input.tuning[row[0]] !== undefined ? row.map((c, j) => (j === col ? input.tuning[row[0] as string]! : c)) : row));
      } else if ((section === 'beams' || section === 'triangles') && Array.isArray(value)) {
        // Two of the original car's nodes can land on one node of the new car: a beam between them
        // is then zero length, and two beams the same ("zero size beam", "duplicated beam"). What the
        // game itself has twice between the same two nodes stays: a spring, then its damper, then the
        // stops. Dropped as repeats, the pickup's front axle had no dampers and the truck never stopped bobbing.
        const seen = new Map<string, string>();
        const alike = new Set<string>();
        let running: JbeamObject = {};
        const n = section === 'beams' ? 2 : 3;
        // A point of the old car's frame: not the set's own, and not the gearbox's.
        const ofFrame = (id: JbeamValue | undefined) => typeof id === 'string' && !own.has(id) && !input.linkedNodes?.[id] && input.anchors[id] !== undefined;
        part[section] = (renameNodes(value) as JbeamValue[]).filter((row, i) => {
          if (isJbeamObject(row)) running = { ...running, ...row };
          if (i === 0 || !Array.isArray(row) || row.slice(0, n).some((c) => typeof c !== 'string')) return true;
          // A beam from one point of the old car's frame to another (an engine's mount brackets, a
          // subframe's braces) was part of that frame. Here both its ends are bolted to the new body
          // on their own, and it can only fight the body: the Bolide's engine brackets broke at
          // spawn and took the engine with them.
          const from = value[i];
          // Where it was made for, its car's own rows stand as they are: two beams the same are twice as stiff.
          if (home) return new Set(row.slice(0, n)).size === n && !(Array.isArray(from) && from.slice(0, n).some((c) => left.has(c as string)));
          if (section === 'beams' && Array.isArray(from) && ofFrame(from[0]) && ofFrame(from[1])) return false;
          if (Array.isArray(from) && from.slice(0, n).some((c) => left.has(c as string))) return false;
          const ids = row.slice(0, n) as string[];
          if (new Set(ids).size < n) return false;
          const key = [...ids].sort().join('|');
          const was = Array.isArray(from) ? (from.slice(0, n) as string[]).sort().join('|') : key;
          if ((seen.get(key) ?? was) !== was) return false;
          seen.set(key, was);
          const same = `${key} ${JSON.stringify([running, row.slice(n)])}`;
          if (alike.has(same)) return false;
          alike.add(same);
          return true;
        });
      } else if (section === 'components') part[section] = renameStrings(renameNodes(value), new Map(Object.entries(input.meshNames)));
      else if (section === 'torsionbars') part[section] = renameNodes(easedBars(value, before, after));
      else part[section] = renameNodes(value);
    }
    out[partNames.get(name)!] = part;
  }
  // A node of the set past the plain-solver limit under its own beams and its bolts (the ETK 800's rear
  // subframe centre: 4 kg under 70 MN/m, ω·Δt 2.09): the game's own solver takes it, a plain one at
  // 2000 Hz blows up there. It gets the weight that puts it inside; the car is a few kilograms heavier.
  const heldSpring = new Map<string, number>();
  for (const h of heldMounts) heldSpring.set(h.node, (heldSpring.get(h.node) ?? 0) + h.spring * h.to.length);
  const ballast = new Map<string, number>();
  for (const id of own) {
    const renamed = nodeIds.get(id) ?? id;
    const k = (ownSpring.get(id) ?? 0) + (heldSpring.get(renamed) ?? 0);
    const w = weights.get(id) ?? 25;
    if (k > 0 && Math.sqrt(k / w) * STABILITY_DT > PLAIN_LIMIT) ballast.set(renamed, Math.ceil(k * (STABILITY_DT / PLAIN_LIMIT) ** 2 * 10) / 10);
  }
  const asInGame = !!home && !mounts.length && !heldMounts.length;
  if (ballast.size && !asInGame)
    for (const part of Object.values(out)) {
      if (!Array.isArray(part.nodes)) continue;
      let running: JbeamValue | undefined;
      part.nodes = part.nodes.map((row) => {
        if (isJbeamObject(row) && 'nodeWeight' in row) running = row.nodeWeight;
        if (!Array.isArray(row) || typeof row[0] !== 'string' || !ballast.has(row[0])) return row;
        const last = row[row.length - 1];
        const nodeWeight = ballast.get(row[0])!;
        // Stated again by another part with more (the split wheel's axle ends, 20 kg on the hub's 4): never less than it had.
        if (coordinate(isJbeamObject(last) && 'nodeWeight' in last ? last.nodeWeight : running, vars) >= nodeWeight) return row;
        return isJbeamObject(last) ? [...row.slice(0, -1), { ...last, nodeWeight }] : [...row, { nodeWeight }];
      });
    }
  const rootName = partNames.get(input.root) ?? input.root;
  const root = out[rootName];
  if (root && extra.length) {
    const nodes = Array.isArray(root.nodes) ? root.nodes : [['id', 'posX', 'posY', 'posZ']];
    root.nodes = [...nodes, ...extra.map(([id, p, w]) => [id, ...p, ...(w ? [{ nodeWeight: w, collision: false, selfCollision: false, group: '' }] : [])] as JbeamValue[])];
  }
  if (root && joints.length) {
    // First in the table: what the set's own rows say further down is not about these.
    const [header, ...rest] = Array.isArray(root.beams) ? root.beams : [['id1:', 'id2:']];
    root.beams = [header!, ...joints, ...rest];
  }
  for (const [name, rows] of Object.entries(homeTables)) {
    if (!root || !rows.length) continue;
    const had = root[name];
    const [header, ...rest] = Array.isArray(had) && had.length ? had : [name === 'triangles' ? ['id1:', 'id2:', 'id3:'] : ['id1:', 'id2:', 'id3:', 'id4:']];
    root[name] = [header!, ...rows, ...rest];
  }
  if (root && (mounts.length || heldMounts.length)) {
    const beams = Array.isArray(root.beams) ? root.beams : [['id1:', 'id2:']];
    root.beams = [
      ...beams,
      { ...MOUNT, beamSpring: bolt, beamType: '|NORMAL', breakGroup: '', deformGroup: '' },
      ...mounts.map(([a, b]) => [a, b] as JbeamValue[]),
      ...heldMounts.flatMap((h): JbeamValue[] => [{ beamSpring: h.spring }, ...h.to.map((b) => [h.node, b])]),
      { beamSpring: bolt },
    ];
  }
  const rootSlot = firstSlotType(input.parts[input.root]) || input.root;
  return { parts: out, rootPart: rootName, rootSlotType: slotTypes.get(rootSlot) ?? rootSlot, attached, warnings, ...(asInGame ? { asInGame } : {}) };
}

/** The tunable variables of a set (from every part's variables table). */
export interface TuningVariable {
  name: string;
  unit: string;
  category: string;
  title: string;
  description: string;
  default: number;
  min: number;
  max: number;
  step: number | null;
}

export function tuningVariables(parts: Record<string, JbeamObject>): TuningVariable[] {
  const out = new Map<string, TuningVariable>();
  for (const body of Object.values(parts)) {
    const table = body.variables;
    if (!Array.isArray(table) || !Array.isArray(table[0])) continue;
    const h = (table[0]).map(String);
    const at = (row: JbeamValue[], k: string) => row[h.indexOf(k)];
    for (const row of table.slice(1)) {
      if (!Array.isArray(row) || typeof row[0] !== 'string' || at(row, 'type') !== 'range') continue;
      const [def, a, b] = [at(row, 'default'), at(row, 'min'), at(row, 'max')];
      if (typeof def !== 'number' || typeof a !== 'number' || typeof b !== 'number') continue;
      const opts = row.find((c) => isJbeamObject(c));
      const step = typeof opts?.stepDis === 'number' ? opts.stepDis : null;
      const text = (k: string, fallback = '') => {
        const v = at(row, k);
        return typeof v === 'string' ? v : fallback;
      };
      out.set(row[0], { name: row[0], unit: text('unit'), category: text('category'), title: text('title', row[0]), description: text('description'), default: def, min: Math.min(a, b), max: Math.max(a, b), step });
    }
  }
  return [...out.values()];
}
