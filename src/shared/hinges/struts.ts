import type { StructNode } from '../project/schema';
import { dist, distToLine, rotateAbout } from './geometry';
import type { Hinge, Vec3 } from './schema';

/**
 * What a hinged part's weight does about its hinge, and the gas struts that hold a lid up. A
 * bonnet or boot lid with nothing to hold it fell shut and latched again half a second after it
 * opened (recorded in the game): the game's own cars carry a soft, strongly compressed beam each
 * side that lifts the lid once it is part way up.
 */

type Axis = Pick<Hinge, 'axis'>;
type Swing = Pick<Hinge, 'axis' | 'openAngle' | 'direction'>;
type Weighted = Pick<StructNode, 'pos' | 'weight'>;

const G = 9.81;
const RAD = Math.PI / 180;

/** Does the hinge line lie down (a lid, lifted open) rather than stand up (a door, swung open)? */
export function isLid({ axis: [a, b] }: Axis): boolean {
  return Math.abs(b[2] - a[2]) / (dist(a, b) || 1) < 0.5;
}

/** How fast `p` moves as the part opens, from `at` degrees open (m per radian). */
export function openingMove(p: Vec3, hinge: Pick<Hinge, 'axis' | 'direction'>, at = 0): Vec3 {
  const [a, b] = hinge.axis;
  const from = rotateAbout(p, a, b, (at - 0.5) * hinge.direction);
  const to = rotateAbout(p, a, b, (at + 0.5) * hinge.direction);
  return [(to[0] - from[0]) / RAD, (to[1] - from[1]) / RAD, (to[2] - from[2]) / RAD];
}

/**
 * How squarely the line from a body point to a point on the part pushes the part open, when it is
 * shut: 1 straight along its swing, 0 across it, negative into the car. A pop-open beam or a seal
 * support picked by distance alone can point inwards, and then it jams the part.
 */
export function pushesOpen(body: Vec3, part: Vec3, hinge: Pick<Hinge, 'axis' | 'direction'>): number {
  const move = openingMove(part, hinge);
  const speed = Math.hypot(...move);
  const length = dist(body, part);
  if (speed < 1e-6 || length < 1e-6) return 0;
  return (move[0] * (part[0] - body[0]) + move[1] * (part[1] - body[1]) + move[2] * (part[2] - body[2])) / speed / length;
}

const PUSH_SQUARE = 0.6; // least the pushing line may point along the swing (cosine)
const PUSH_ARM = 0.6; // of the latch's distance from the hinge: nearer in, the push has no leverage

/**
 * Where a part is pushed open from: a body node and one of the part's nodes out by the latch, the
 * line between them along the part's swing. The latch's own two nodes sit in the same place, so a
 * push between them goes any way at all (both of the practice car's doors went into the cabin).
 */
export function pushPair(hinge: Pick<Hinge, 'axis' | 'direction' | 'latch'>, partNodes: readonly StructNode[], bodyNodes: readonly StructNode[]): { body: StructNode; part: StructNode } | null {
  if (!hinge.latch) return null;
  const arm = distToLine(hinge.latch, hinge.axis[0], hinge.axis[1]);
  let best: { body: StructNode; part: StructNode } | null = null;
  let bestScore = -Infinity;
  for (const part of partNodes) {
    if (distToLine(part.pos, hinge.axis[0], hinge.axis[1]) < arm * PUSH_ARM) continue;
    for (const body of bodyNodes) {
      const d = dist(body.pos, part.pos);
      if (d < 0.05) continue;
      const square = pushesOpen(body.pos, part.pos, hinge);
      // A short line bends least; one across the car still beats one that points the wrong way.
      const score = square - 0.3 * d - 0.3 * dist(part.pos, hinge.latch);
      if (square >= PUSH_SQUARE && score > bestScore) {
        bestScore = score;
        best = { body, part };
      }
    }
  }
  return best;
}

/** How far a pop-open beam is compressed: 2.3 % as the game's own, but never more than 6 mm (a long one would kick). */
export function popPrecompression(a: Vec3, b: Vec3): number {
  return Math.round((1 + Math.min(0.023, 0.006 / Math.max(0.01, dist(a, b)))) * 10000) / 10000;
}

/** The turning force (Nm) the part's weight holds it shut with, `at` degrees open. */
export function weightMoment(nodes: readonly Weighted[], hinge: Pick<Hinge, 'axis' | 'direction'>, at = 0): number {
  return nodes.reduce((sum, n) => sum + n.weight * G * openingMove(n.pos, hinge, at)[2], 0);
}

/**
 * The push at the latch that opens a part when it is let go, and for how long. A door swings on an
 * upright hinge and 50 N moves it; a lid has to be lifted: half as much again as holds it up.
 */
export function openingPush(hinge: Pick<Hinge, 'axis' | 'direction' | 'latch'>, nodes: readonly Weighted[], at: Vec3 | null = hinge.latch): { force: number; seconds: number } {
  const door = { force: 50, seconds: 0.45 };
  const arm = at ? distToLine(at, hinge.axis[0], hinge.axis[1]) : 0;
  if (!isLid(hinge) || arm < 0.05) return door;
  const force = Math.round(Math.min(900, (1.5 * weightMoment(nodes, hinge)) / arm));
  return force > 50 ? { force, seconds: 0.7 } : door;
}

/**
 * A door's check strap: the drag (N per m/s) on its opening limit that uses up the latch's push just
 * as the door is fully open. Without it a door either bounced off its stop and shut itself again, or
 * (with the drag in the pop-open beam) never got clear of its latch. Both were recorded in the game.
 */
export function checkStrap(hinge: Pick<Hinge, 'axis' | 'direction' | 'latch' | 'openAngle'>, part: Vec3, body: Vec3, push: { force: number; seconds: number }, at: Vec3 | null = hinge.latch): number {
  if (isLid(hinge) || !at) return 0;
  const l = lengths(part, body, hinge);
  const step = (hinge.openAngle * RAD) / STEPS;
  let grip = 0;
  for (let i = 1; i <= STEPS; i++) grip += (l[i]! - l[i - 1]!) ** 2 / step;
  const turn = push.force * push.seconds * distToLine(at, hinge.axis[0], hinge.axis[1]);
  return grip > 1e-4 ? Math.round(Math.min(CHECK_MAX, turn / grip)) : 0;
}

const CHECK_MAX = 800;
const STEPS = 8;
const STRUT_REACH = 0.8; // m from the hinge line the strut's body end may be

/** The strut's length at each step from shut to fully open. */
function lengths(part: Vec3, body: Vec3, hinge: Swing): number[] {
  return Array.from({ length: STEPS + 1 }, (_, i) => dist(rotateAbout(part, hinge.axis[0], hinge.axis[1], (hinge.openAngle * hinge.direction * i) / STEPS), body));
}

/** How much the strut lengthens per radian when fully open: its grip on the part there. */
function gripAtOpen(l: readonly number[], hinge: Swing): number {
  return (l[STEPS]! - l[STEPS - 1]!) / ((hinge.openAngle * RAD) / STEPS);
}

/**
 * Where a lid's struts go: one each side, from a body node to a node part way along the lid, always
 * lengthening as it opens, the pair that still pushes hardest when it is fully open.
 */
export function strutPlaces(hinge: Swing, partNodes: readonly StructNode[], bodyNodes: readonly StructNode[]): [string, string][] {
  if (!isLid(hinge)) return [];
  const [a, b] = hinge.axis;
  const span = dist(a, b) || 1;
  const along = (p: readonly number[]) => ((p[0]! - a[0]) * (b[0] - a[0]) + (p[1]! - a[1]) * (b[1] - a[1]) + (p[2]! - a[2]) * (b[2] - a[2])) / (span * span);
  const arm = (p: StructNode) => distToLine(p.pos, a, b);
  const far = Math.max(0, ...partNodes.map(arm));
  type Place = { part: StructNode; body: StructNode; grip: number };
  const sides: Place[][] = [];
  for (const first of [true, false]) {
    const mine = (p: StructNode) => along(p.pos) < 0.5 === first;
    const places: Place[] = [];
    for (const p of partNodes) {
      if (!mine(p) || arm(p) < far * 0.2 || arm(p) > far * 0.75) continue;
      for (const q of bodyNodes) {
        if (!mine(q) || arm(q) > STRUT_REACH || dist(p.pos, q.pos) > STRUT_REACH) continue;
        const l = lengths(p.pos, q.pos, hinge);
        if (l[0]! < 0.12 || l.some((x, i) => i > 0 && x <= l[i - 1]!)) continue;
        const grip = gripAtOpen(l, hinge);
        if (grip > 0.05) places.push({ part: p, body: q, grip });
      }
    }
    sides.push(places.sort((x, y) => y.grip - x.grip));
  }
  const [left, right] = sides;
  // One strut alone would twist the lid, and so would two that don't match.
  if (!left?.length || !right?.length) return [];
  const mirrored = (p: StructNode, q: StructNode) => Math.abs(along(p.pos) + along(q.pos) - 1) * span < 0.04 && Math.abs(arm(p) - arm(q)) < 0.04;
  let pair: [Place, Place] = [left[0]!, right[0]!];
  let bestGrip = 0;
  for (const x of left) {
    const y = right.find((r) => mirrored(x.part, r.part) && mirrored(x.body, r.body));
    if (y && x.grip + y.grip > bestGrip) {
      bestGrip = x.grip + y.grip;
      pair = [x, y];
    }
  }
  return pair.map((p) => [p.part.id, p.body.id]);
}

export interface StrutValues {
  spring: number;
  precompression: number;
}

const HOLDS = 1.6; // times the lid's weight, fully open
const SOFT = 350; // N/m: the game's own hood struts
const MAX_PRECOMPRESSION = 3;

/** One strut's spring and how far it is compressed, so that `count` of them hold the part open. */
export function strutValues(hinge: Swing, nodes: readonly Weighted[], part: Vec3, body: Vec3, count: number): StrutValues {
  const l = lengths(part, body, hinge);
  const grip = gripAtOpen(l, hinge);
  const moment = Math.max(5, weightMoment(nodes, hinge, hinge.openAngle));
  const force = Math.min(3000, (HOLDS * moment) / Math.max(1, count) / Math.max(0.05, grip));
  // A longer travel than the compression allows needs a stiffer spring, not a longer one.
  const travel = MAX_PRECOMPRESSION * l[0]! - l[STEPS]!;
  const spring = Math.max(SOFT, travel > 0.01 ? force / travel : SOFT);
  return { spring: Math.round(spring), precompression: Math.round(((l[STEPS]! + force / spring) / l[0]!) * 1000) / 1000 };
}

export interface FittedStrut extends StrutValues {
  part: Vec3;
  body: Vec3;
}

/**
 * The pull that shuts a part again, kept up until it latches (the game stops it there, and the
 * game's own doors get 3 s too). A lid has to be pulled down against its struts: half as much again
 * as it takes at the hardest point of the way. At a fixed 60 N for half a second the practice car's
 * doors stopped half way and its lids didn't move (recorded in the game).
 */
export function closingPush(hinge: Swing, nodes: readonly Weighted[], pair: { part: Vec3; body: Vec3 } | null, struts: readonly FittedStrut[]): { force: number; seconds: number } {
  let needed = 0;
  if (pair)
    for (let i = 1; i <= STEPS; i++) {
      const deg = (hinge.openAngle * i) / STEPS;
      const step = (hinge.openAngle * RAD) / STEPS;
      const up = struts.reduce((sum, s) => {
        const l = lengths(s.part, s.body, hinge);
        return sum + Math.max(0, s.spring * (s.precompression * l[0]! - l[i]!)) * ((l[i]! - l[i - 1]!) / step);
      }, 0);
      const l = lengths(pair.part, pair.body, hinge);
      const grip = (l[i]! - l[i - 1]!) / step;
      if (grip > 0.05) needed = Math.max(needed, (up - weightMoment(nodes, hinge, deg)) / grip);
    }
  return { force: Math.round(Math.min(1500, Math.max(60, 1.5 * needed))), seconds: 3 };
}
