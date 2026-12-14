import { dist, limiterBound } from '../hinges/geometry';
import { isLid, openingMove } from '../hinges/struts';
import { HINGE_DEFAULTS, hingeAction, type Hinge, type LatchSaid, type Vec3 } from '../hinges/schema';
import type { StructBeam, StructNode } from '../project/schema';
import { isJbeamObject, type JbeamValue } from '../jbeam/parse';
import { rowsOf } from '../systems/sections';

/**
 * A car opened from the game: what opens on it, put back as hinges. The game only knows nodes, beams
 * and which two nodes each latch holds together, so the rest is read from those: the hinge line from
 * the part's nodes that are tied firmly to the car, the opening angle from its limiter. Left out,
 * the copy's doors and hood had no latch and stood open (seen in the game).
 */

/** Which part each one is fitted to, from the slots the game has them in (a mirror on its door); none = the car itself. */
export function fittedTo(paths: Readonly<Record<string, string>>): Map<string, string> {
  const slot = (path: string) => path.split('/').slice(0, -1).join('/');
  const inSlot = new Map(Object.entries(paths).map(([part, path]) => [slot(path), part]));
  const out = new Map<string, string>();
  for (const [part, path] of Object.entries(paths)) {
    // Up the slots: one with nothing of its own in the car is passed over.
    for (let up = slot(slot(path)); up.includes('/'); up = slot(up)) {
      const on = inSlot.get(up);
      if (on && on !== part) {
        out.set(part, on);
        break;
      }
    }
  }
  return out;
}

/** What a latch's own section says of its sounds and its reach (the ETK I's doors shut with another car's click without it). */
export function latchSaid(section: JbeamValue | undefined, nodes: readonly string[]): LatchSaid | undefined {
  if (!isJbeamObject(section ?? null)) return undefined;
  const said = section as Record<string, JbeamValue>;
  const out: LatchSaid = {};
  for (const k of ['attachSoundEvent', 'detachSoundEvent', 'breakSoundEvent'] as const) if (typeof said[k] === 'string' && said[k].length <= 200) out[k] = said[k];
  for (const k of ['attachSoundVolume', 'detachSoundVolume'] as const) if (typeof said[k] === 'number' && said[k] >= 0) out[k] = said[k];
  const rows = rowsOf(said.couplerNodes).rows;
  const row = rows.find((r) => [r.values.cid1, r.values.cid2].every((id) => typeof id === 'string' && nodes.includes(id))) ?? (rows.length === 1 ? rows[0] : undefined);
  const reach = ['autoCouplingRadius', 'autoCouplingLockRadius', 'autoCouplingSpeed', 'couplingStartRadius'].map((k) => row?.values[k]);
  if (reach.every((x): x is number => typeof x === 'number' && x >= 0)) out.reach = reach as [number, number, number, number];
  // Where the game pushes: either end it says nothing of is the latch's own.
  const forceOf = (r: (typeof rows)[number] | undefined): { force?: [string, string] } => {
    const say = (k: string) => r?.values[k] ?? r?.options[k];
    const [a, b] = [say('forceCid1'), say('forceCid2')];
    if (typeof a !== 'string' && typeof b !== 'string') return {};
    const ends = [typeof a === 'string' ? a : r!.values.cid1, typeof b === 'string' ? b : r!.values.cid2];
    return ends.every((x): x is string => typeof x === 'string') ? { force: ends as [string, string] } : {};
  };
  if (typeof row?.values.cid1 === 'string' && nodes.includes(row.values.cid1)) out.first = row.values.cid1;
  Object.assign(out, forceOf(row));
  const openWhen = rowsOf(said.openForceConditions).rows.flatMap((r) => {
    const { advancedCouplerControlName: latch, requiredStates: states } = r.values;
    return typeof latch === 'string' && Array.isArray(states) ? [{ latch, states: states.filter((s): s is string => typeof s === 'string') }] : [];
  });
  if (openWhen.length && openWhen.length <= 16) out.openWhen = openWhen;
  const pairs = rows.flatMap((r) => {
    const { cid1, cid2, autoCouplingStrength: strength } = r.values;
    return r !== row && typeof cid1 === 'string' && typeof cid2 === 'string' ? [{ nodes: [cid1, cid2] as [string, string], strength: typeof strength === 'number' && strength >= 0 ? strength : HINGE_DEFAULTS.latchStrength, ...forceOf(r) }] : [];
  });
  if (pairs.length && pairs.length <= 64) out.pairs = pairs;
  return Object.keys(out).length ? out : undefined;
}

export interface GameLatch {
  name: string;
  part: string;
  /** The two nodes it holds together, either way round. */
  id1: string;
  id2: string;
  strength?: number | false;
  /** How the game pushes it open and pulls it shut: newtons and seconds, then newtons and seconds. */
  push?: [number, number, number, number];
}

const FIRM = 100_000; // N/m: a beam this stiff holds the part, rather than cushions it
const APART = 0.15; // m the two ends of a hinge line are at least apart

export interface Recovered {
  hinge: (Omit<Hinge, 'id'> & { latchNodes: [string, string] }) | null;
  /** Beams to rename for what they do; by index into the beams given. */
  kinds: Map<number, StructBeam['kind']>;
  /** Its latch could not be put back as a hinge: the beams that would push it open, to leave out, and ones that hold it shut instead. */
  drop: Set<number>;
  weld: { id1: string; id2: string }[];
}

export function recoverHinge(
  part: { id: string; taxonomyId: string; position: string | null },
  latch: GameLatch,
  nodes: readonly StructNode[],
  beams: readonly StructBeam[],
  /** The part and everything fitted to it moves; the rest is the car. */
  moving: ReadonlySet<string> = new Set([part.id]),
): Recovered {
  const at = new Map(nodes.map((n) => [n.id, n]));
  const ours = (id: string) => moving.has(at.get(id)?.partId ?? '');
  const out: Recovered = { hinge: null, kinds: new Map(), drop: new Set(), weld: [] };
  const a = at.get(latch.id1);
  const b = at.get(latch.id2);
  if (!a || !b) return out;

  // The latch nodes: the one built into the part, and the one built into the car. Both can belong to
  // the part (JBeam Forge's own do), so it is the beams that tell.
  const ties = (id: string) => beams.reduce((n, x) => n + (x.id1 === id ? (ours(x.id2) ? 1 : -1) : x.id2 === id ? (ours(x.id1) ? 1 : -1) : 0), 0);
  const [latchPart, latchBody] = ties(a.id) >= ties(b.id) ? [a, b] : [b, a];
  const inPart = (id: string) => id !== latchBody.id && ours(id);

  const num = (v: unknown, or: number) => (typeof v === 'number' ? v : or);
  const firm = new Map<string, number>();
  const limits: number[] = [];
  const pushes: number[] = [];
  beams.forEach((x, i) => {
    const [p, q] = inPart(x.id1) ? [x.id1, x.id2] : [x.id2, x.id1];
    if (!inPart(p) || inPart(q) || q === latchBody.id || p === latchPart.id) return;
    const type = typeof x.options?.beamType === 'string' ? x.options.beamType.replace('|', '') : 'NORMAL';
    const squeezed = num(x.options?.beamPrecompression, 1);
    if (type === 'BOUNDED') {
      limits.push(i);
      out.kinds.set(i, 'limit');
    } else if (type === 'SUPPORT') {
      if (squeezed > 1.001) pushes.push(i);
      out.kinds.set(i, squeezed > 1.001 ? 'popopen' : 'support');
    } else if (squeezed > 1.2) {
      pushes.push(i);
      out.kinds.set(i, 'strut');
    } else if (num(x.options?.beamSpring, 1e6) >= FIRM) {
      firm.set(p, (firm.get(p) ?? 0) + 1);
    }
  });

  const pivots = [...firm].filter(([, n]) => n >= 2).map(([id]) => at.get(id)!);
  let axis: [Vec3, Vec3] | null = null;
  for (const p of pivots) for (const q of pivots) if (p.id < q.id && dist(p.pos, q.pos) > (axis ? dist(...axis) : APART)) axis = [[...p.pos], [...q.pos]];

  if (!axis || dist(latchPart.pos, axis[0]) < APART) {
    // Held shut instead: it can't swing on a line nobody can tell, and an open latch is worse.
    out.kinds.clear();
    for (const i of pushes) out.drop.add(i);
    const near = nodes.filter((n) => !inPart(n.id) && n.id !== latchBody.id && dist(n.pos, latchPart.pos) > 0.03).sort((x, y) => dist(x.pos, latchPart.pos) - dist(y.pos, latchPart.pos));
    out.weld = near.slice(0, 4).map((n) => ({ id1: latchPart.id, id2: n.id }));
    return out;
  }
  beams.forEach((x, i) => {
    const pivot = pivots.some((p) => p.id === x.id1 || p.id === x.id2);
    if (pivot && !out.kinds.has(i) && inPart(x.id1) !== inPart(x.id2)) out.kinds.set(i, 'hinge');
  });

  // Out from the car for a door, up for a lid.
  const lid = isLid({ axis });
  const move = openingMove(latchPart.pos, { axis, direction: 1 });
  const outward = lid ? move[2] : move[0] * (latchPart.pos[0] >= 0 ? 1 : -1);
  const direction: 1 | -1 = outward >= 0 ? 1 : -1;
  let openAngle = lid ? 60 : 65;
  for (const i of limits) {
    const x = beams[i]!;
    const [p, q] = inPart(x.id1) ? [at.get(x.id1)!, at.get(x.id2)!] : [at.get(x.id2)!, at.get(x.id1)!];
    const bound = num(x.options?.beamLongBound, 0);
    if (bound <= 0.011) continue;
    let deg = 10;
    while (deg < 120 && limiterBound(p.pos, q.pos, axis, deg * direction) < bound) deg += 1;
    if (deg < 120) {
      openAngle = deg;
      break;
    }
  }
  out.hinge = {
    partId: part.id,
    axis,
    openAngle,
    direction,
    latch: [...latchPart.pos],
    handles: [],
    // Two doors with no side said would share one latch: which side it's on says it.
    action: hingeAction(part.taxonomyId, part.position ?? (lid ? null : latchPart.pos[0] >= 0 ? 'L' : 'R')).action,
    ...HINGE_DEFAULTS,
    ...(typeof latch.strength === 'number' && latch.strength > 0 ? { latchStrength: latch.strength } : {}),
    latchNodes: [latchBody.id, latchPart.id],
    ...(latch.push && latch.push.length === 4 && latch.push.every((x) => Number.isFinite(x) && x >= 0) ? { push: latch.push } : {}),
  };
  return out;
}
