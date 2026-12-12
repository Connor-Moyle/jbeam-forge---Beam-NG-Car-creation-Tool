import { bounds, type ProxyMesh } from './mesh';
import { principalAxes } from './shapes';
import { isMirrorSymmetric } from './symmetry';

/**
 * BeamNG-style rows ("lattice"): structure laid out the way the game's own cars are built, in rows
 * and rings rather than as an even net over the skin.
 *
 * - **Shells** (a body, a frame, a cab, an engine block): rings at stations along the part's length,
 *   closer together where its shape changes (pillars, bumper ends, wheel arches). Every ring has the
 *   same number of nodes, taken at the same share of the way round its cross-section, so each row of
 *   nodes runs the whole length of the part as one design line (a roof rail, a waist line, a sill).
 *   Rows and rings make quads; each ring is tied across the inside to its opposite side, as the
 *   game's bodies are through the cabin.
 * - **Panels** (doors, hood, boot lid, roof, glass, bumpers): rows and columns laid over the panel
 *   and dropped onto its outer face, with the last node of each row moved out to the panel's edge.
 *
 * Symmetric parts are built on their left half and mirrored, so every node off the centre line has
 * an exact twin. The result is a ProxyMesh: quads as two triangles each, the cross ties as extra
 * edges; deriveStructure turns it into nodes, beams (the quads' other diagonals come from bracing),
 * collision triangles and names.
 */

export interface LatticeOptions {
  targetVertices: number;
  /** Mirror the left half when the part is symmetric about X = 0. */
  symmetry: boolean;
}

type V3 = [number, number, number];

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Thinner than this share of its middle extent, a part is a flat panel. */
const FLAT_RATIO = 0.12;
/** A part whose cross-sections are hit in at least this share of directions from their middle is a closed shell. */
const CLOSED_SHARE = 0.5;
/** …and no single opening wider than this share of the way round. */
const OPEN_GAP = 0.3;

export type LatticeKind = 'shell' | 'flat' | 'curved';

/** How a part is laid out: a closed shell in rings, a flat panel as a grid, a curved panel swept along its length. */
export function latticeKind(input: ProxyMesh, symmetric: boolean): LatticeKind {
  const { axes } = principalAxes(input.positions);
  const ext = axes.map((a) => extent(input.positions, a));
  if (ext[2]! < FLAT_RATIO * Math.max(1e-6, ext[1]!)) return 'flat';
  // Closed: seen from the middle of its cross-sections, the part surrounds it.
  const f = shellFrame(input.positions, symmetric);
  const sp = spans(input, f.a);
  let t0 = Infinity;
  let t1 = -Infinity;
  for (let i = 0; i < sp.lo.length; i++) {
    t0 = Math.min(t0, sp.lo[i]!);
    t1 = Math.max(t1, sp.hi[i]!);
  }
  let shares = 0;
  let gaps = 0;
  let count = 0;
  for (let i = 1; i <= 7; i++) {
    const t = t0 + ((t1 - t0) * i) / 8;
    const hits = rayHits(slice(input, f, t, cutBy(sp, t)), symmetric ? 0 : null, null);
    if (!hits) continue;
    shares += hits.share;
    gaps += hits.gap;
    count++;
  }
  // A shell surrounds its middle, openings and all (doors, windows); an open panel leaves one side open.
  return count && shares / count >= CLOSED_SHARE && gaps / count <= OPEN_GAP ? 'shell' : 'curved';
}

export function latticeProxy(input: ProxyMesh, opts: LatticeOptions): ProxyMesh {
  const n = input.positions.length / 3;
  if (n < 4 || input.index.length < 9) return input;
  const symmetric = opts.symmetry && isMirrorSymmetric(input.positions);
  const target = Math.max(8, Math.round(opts.targetVertices));
  const kind = latticeKind(input, symmetric);
  return kind === 'flat' ? panelGrid(input, target, symmetric) : kind === 'shell' ? shellRings(input, target, symmetric) : curvedSweep(input, target, symmetric);
}

function extent(p: ArrayLike<number>, a: V3): number {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < p.length; i += 3) {
    const d = p[i]! * a[0] + p[i + 1]! * a[1] + p[i + 2]! * a[2];
    if (d < lo) lo = d;
    if (d > hi) hi = d;
  }
  return hi - lo;
}

// ---------------------------------------------------------------- shells: rings along the length

/** Rays cast round a cross-section to find its outline. */
const RAYS = 96;
/** Cross-sections sampled to decide where the rings go. */
const PROBES = 48;
/** How much a change of shape pulls rings together, against plain distance along the part. */
const SHAPE_PULL = 3;

interface Frame {
  /** Along the part. */
  a: V3;
  /** Across (left, +X, for a car-aligned part). */
  b1: V3;
  /** Up. */
  b2: V3;
}

/** A car part runs along Y; anything else along its longest axis. */
function shellFrame(p: ArrayLike<number>, symmetric: boolean): Frame {
  const { min, max } = bounds(p);
  const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  if (symmetric || size[1]! >= 0.8 * Math.max(size[0]!, size[2]!)) return { a: [0, 1, 0], b1: [1, 0, 0], b2: [0, 0, 1] };
  const { axes } = principalAxes(p);
  const a = axes[0]!;
  // Keep "up" up where the part allows it.
  const up: V3 = Math.abs(a[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const b1 = norm(cross(up, a));
  const b2 = norm(cross(a, b1));
  return { a, b1, b2 };
}

/** Where the triangles cut the plane `a·x = t`, as 2D segments in (b1, b2). */
function slice(input: ProxyMesh, f: Frame, t: number, tris: Int32Array): number[] {
  const p = input.positions;
  const idx = input.index;
  const out: number[] = [];
  const P = (v: number): V3 => [p[v * 3]!, p[v * 3 + 1]!, p[v * 3 + 2]!];
  for (let k = 0; k < tris.length; k++) {
    const tri = tris[k]! * 3;
    const vs = [P(idx[tri]!), P(idx[tri + 1]!), P(idx[tri + 2]!)];
    const d = vs.map((v) => dot(v, f.a) - t);
    const pts: V3[] = [];
    for (let e = 0; e < 3; e++) {
      const d0 = d[e]!;
      const d1 = d[(e + 1) % 3]!;
      if ((d0 < 0 && d1 >= 0) || (d0 >= 0 && d1 < 0)) {
        const s = d0 / (d0 - d1);
        const v0 = vs[e]!;
        const v1 = vs[(e + 1) % 3]!;
        pts.push([v0[0] + (v1[0] - v0[0]) * s, v0[1] + (v1[1] - v0[1]) * s, v0[2] + (v1[2] - v0[2]) * s]);
      }
    }
    if (pts.length === 2) out.push(dot(pts[0]!, f.b1), dot(pts[0]!, f.b2), dot(pts[1]!, f.b1), dot(pts[1]!, f.b2));
  }
  return out;
}

/** Triangles sorted by their span along `a`, to find those a plane cuts quickly. */
function spans(input: ProxyMesh, a: V3): { lo: Float64Array; hi: Float64Array } {
  const p = input.positions;
  const idx = input.index;
  const m = idx.length / 3;
  const lo = new Float64Array(m);
  const hi = new Float64Array(m);
  for (let t = 0; t < m; t++) {
    let l = Infinity;
    let h = -Infinity;
    for (let k = 0; k < 3; k++) {
      const v = idx[t * 3 + k]! * 3;
      const d = p[v]! * a[0] + p[v + 1]! * a[1] + p[v + 2]! * a[2];
      if (d < l) l = d;
      if (d > h) h = d;
    }
    lo[t] = l;
    hi[t] = h;
  }
  return { lo, hi };
}

function cutBy(sp: { lo: Float64Array; hi: Float64Array }, t: number): Int32Array {
  const out: number[] = [];
  for (let i = 0; i < sp.lo.length; i++) if (sp.lo[i]! <= t && sp.hi[i]! >= t) out.push(i);
  return Int32Array.from(out);
}

/**
 * The farthest point the section reaches in each of RAYS directions from an eye (angle 0 straight
 * up, increasing towards +b1): NaN where a ray meets nothing. The eye is the section's middle unless
 * given (centreX pins its across position for symmetric parts).
 */
function rayHits(seg: number[], centreX: number | null, eye: [number, number] | null): { cx: number; cy: number; r: Float64Array; share: number; gap: number } | null {
  if (seg.length < 8) return null;
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < seg.length; i += 2) {
    x0 = Math.min(x0, seg[i]!);
    x1 = Math.max(x1, seg[i]!);
    y0 = Math.min(y0, seg[i + 1]!);
    y1 = Math.max(y1, seg[i + 1]!);
  }
  const cx = eye ? eye[0] : (centreX ?? (x0 + x1) / 2);
  const cy = eye ? eye[1] : (y0 + y1) / 2;
  const r = new Float64Array(RAYS).fill(NaN);
  let hit = 0;
  for (let k = 0; k < RAYS; k++) {
    const th = (k / RAYS) * Math.PI * 2;
    const dx = Math.sin(th);
    const dy = Math.cos(th);
    let best = -1;
    for (let i = 0; i < seg.length; i += 4) {
      const px = seg[i]! - cx;
      const py = seg[i + 1]! - cy;
      const qx = seg[i + 2]! - cx;
      const qy = seg[i + 3]! - cy;
      const ex = qx - px;
      const ey = qy - py;
      const den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-12) continue;
      const sDist = (px * ey - py * ex) / den;
      const u = (px * dy - py * dx) / den;
      if (sDist > 0 && u >= 0 && u <= 1 && sDist > best) best = sDist;
    }
    if (best > 0) {
      r[k] = best;
      hit++;
    }
  }
  if (!hit) return null;
  // The longest run of misses round the circle: an open panel's open side, or a shell's widest opening.
  let gap = 0;
  for (let k = 0; k < RAYS; k++) {
    if (!Number.isNaN(r[k]!) || Number.isNaN(r[(k + RAYS - 1) % RAYS]!)) continue;
    let len = 0;
    while (len < RAYS && Number.isNaN(r[(k + len) % RAYS]!)) len++;
    gap = Math.max(gap, len);
  }
  return { cx, cy, r, share: hit / RAYS, gap: gap / RAYS };
}

/**
 * A cross-section's outline: from its middle, the farthest point the section reaches in each of
 * RAYS directions (angle 0 straight up, increasing towards +b1). Hollows open to the middle are
 * followed (a wheel arch seen from inside the car), unlike a hull. Null for an empty section.
 */
function outline(seg: number[], centreX: number | null): { cx: number; cy: number; r: Float64Array } | null {
  if (seg.length < 8) return null;
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < seg.length; i += 2) {
    x0 = Math.min(x0, seg[i]!);
    x1 = Math.max(x1, seg[i]!);
    y0 = Math.min(y0, seg[i + 1]!);
    y1 = Math.max(y1, seg[i + 1]!);
  }
  const cx = centreX ?? (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const r = new Float64Array(RAYS).fill(NaN);
  for (let k = 0; k < RAYS; k++) {
    const th = (k / RAYS) * Math.PI * 2;
    const dx = Math.sin(th);
    const dy = Math.cos(th);
    let best = -1;
    for (let i = 0; i < seg.length; i += 4) {
      // Ray (cx,cy)+s(dx,dy) against segment p+u(q-p).
      const px = seg[i]! - cx;
      const py = seg[i + 1]! - cy;
      const qx = seg[i + 2]! - cx;
      const qy = seg[i + 3]! - cy;
      const ex = qx - px;
      const ey = qy - py;
      const den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-12) continue;
      const s = (px * ey - py * ex) / den;
      const u = (px * dy - py * dx) / den;
      if (s > 0 && u >= 0 && u <= 1 && s > best) best = s;
    }
    if (best > 0) r[k] = best;
  }
  // Directions that hit nothing (a section open on one side) take their neighbours' reach.
  let any = false;
  for (let k = 0; k < RAYS; k++) if (!Number.isNaN(r[k]!)) any = true;
  if (!any) return null;
  for (let k = 0; k < RAYS; k++) {
    if (!Number.isNaN(r[k]!)) continue;
    let a = k;
    let b = k;
    while (Number.isNaN(r[(a + RAYS) % RAYS]!)) a--;
    while (Number.isNaN(r[b % RAYS]!)) b++;
    const ra = r[(a + RAYS) % RAYS]!;
    const rb = r[b % RAYS]!;
    r[k] = ra + ((rb - ra) * (k - a)) / (b - a);
  }
  return { cx, cy, r };
}

/** `count` points spread evenly along the outline from angle `from` to `to` (radians), ends included. */
function resample(o: { cx: number; cy: number; r: Float64Array }, from: number, to: number, count: number): [number, number][] {
  const steps = 240;
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const th = from + ((to - from) * i) / steps;
    const f = (((th / (Math.PI * 2)) % 1) + 1) % 1;
    const kf = f * RAYS;
    const k0 = Math.floor(kf) % RAYS;
    const k1 = (k0 + 1) % RAYS;
    const rr = o.r[k0]! + (o.r[k1]! - o.r[k0]!) * (kf - Math.floor(kf));
    pts.push([o.cx + Math.sin(th) * rr, o.cy + Math.cos(th) * rr]);
  }
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  const total = cum[cum.length - 1]!;
  const out: [number, number][] = [];
  let j = 0;
  for (let i = 0; i < count; i++) {
    const want = count === 1 ? 0 : (total * i) / (count - 1);
    while (j < cum.length - 2 && cum[j + 1]! < want) j++;
    const span = cum[j + 1]! - cum[j]! || 1;
    const s = (want - cum[j]!) / span;
    out.push([pts[j]![0] + (pts[j + 1]![0] - pts[j]![0]) * s, pts[j]![1] + (pts[j + 1]![1] - pts[j]![1]) * s]);
  }
  return out;
}

/** The nearest point on the section's segments (a node filled in across an opening lands on its edge). */
function snap(seg: number[], x: number, y: number): [number, number] {
  let best = Infinity;
  let bx = x;
  let by = y;
  for (let i = 0; i < seg.length; i += 4) {
    const px = seg[i]!;
    const py = seg[i + 1]!;
    const ex = seg[i + 2]! - px;
    const ey = seg[i + 3]! - py;
    const l2 = ex * ex + ey * ey;
    const u = l2 > 0 ? Math.max(0, Math.min(1, ((x - px) * ex + (y - py) * ey) / l2)) : 0;
    const qx = px + ex * u;
    const qy = py + ey * u;
    const d = (qx - x) ** 2 + (qy - y) ** 2;
    if (d < best) {
      best = d;
      bx = qx;
      by = qy;
    }
  }
  return [bx, by];
}

/** Where the section crosses the centre line nearest to height `y` (null if it never does). */
function onCentre(seg: number[], y: number): number | null {
  let best: number | null = null;
  for (let i = 0; i < seg.length; i += 4) {
    const x0 = seg[i]!;
    const x1 = seg[i + 2]!;
    if ((x0 < 0 && x1 < 0) || (x0 > 0 && x1 > 0) || x0 === x1) continue;
    const u = x0 / (x0 - x1);
    const yy = seg[i + 1]! + (seg[i + 3]! - seg[i + 1]!) * u;
    if (best === null || Math.abs(yy - y) < Math.abs(best - y)) best = yy;
  }
  return best;
}

/** Grid counts for an area of `along × across` holding about `target` nodes. */
function fit(along: number, across: number, target: number, mirrored: boolean): { stations: number; per: number; spacing: number } {
  let spacing = Math.sqrt((along * across) / target);
  let best = { stations: 2, per: 2, spacing };
  for (let i = 0; i < 12; i++) {
    const per = Math.max(2, Math.round(across / spacing) + 1);
    const stations = mirrored ? 2 * Math.max(1, Math.round(along / 2 / spacing)) + 1 : Math.max(2, Math.round(along / spacing) + 1);
    best = { stations, per, spacing };
    const n = stations * per;
    if (n <= target * 1.15 && n >= target * 0.8) break;
    spacing *= Math.sqrt(n / target);
  }
  return best;
}

function perimeter(o: { r: Float64Array }): number {
  let s = 0;
  for (let k = 0; k < RAYS; k++) {
    const a0 = (k / RAYS) * Math.PI * 2;
    const a1 = ((k + 1) / RAYS) * Math.PI * 2;
    const r0 = o.r[k]!;
    const r1 = o.r[(k + 1) % RAYS]!;
    s += Math.hypot(Math.sin(a1) * r1 - Math.sin(a0) * r0, Math.cos(a1) * r1 - Math.cos(a0) * r0);
  }
  return s;
}

function shellRings(input: ProxyMesh, target: number, symmetric: boolean): ProxyMesh {
  const f = shellFrame(input.positions, symmetric);
  const sp = spans(input, f.a);
  let t0 = Infinity;
  let t1 = -Infinity;
  for (let i = 0; i < sp.lo.length; i++) {
    t0 = Math.min(t0, sp.lo[i]!);
    t1 = Math.max(t1, sp.hi[i]!);
  }
  const length = t1 - t0;
  if (!(length > 1e-4)) return input;
  const inset = length * 0.015;
  const centreX = symmetric ? 0 : null;
  // Probe the shape along the part: its size, and how fast it changes.
  const probes: { t: number; o: ReturnType<typeof outline> }[] = [];
  for (let i = 0; i < PROBES; i++) {
    const t = t0 + inset + ((length - 2 * inset) * i) / (PROBES - 1);
    probes.push({ t, o: outline(slice(input, f, t, cutBy(sp, t)), centreX) });
  }
  const live = probes.filter((x) => x.o);
  if (live.length < 2) return input;
  const meanPerimeter = live.reduce((s, x) => s + perimeter(x.o!), 0) / live.length;
  const sized = fit(length, meanPerimeter, target, false);
  const ringCount = sized.stations;
  // Nodes per ring: even, so a symmetric ring has a node on the centre line top and bottom and twins between.
  const perRing = Math.max(4, 2 * Math.round((sized.per - 1) / 2));
  // Rings where the shape changes: equal steps of (distance + SHAPE_PULL × change of the outline).
  const cost = [0];
  for (let i = 1; i < live.length; i++) {
    const a = live[i - 1]!.o!;
    const b = live[i]!.o!;
    let change = 0;
    for (let k = 0; k < RAYS; k++) change += Math.abs(a.r[k]! - b.r[k]!) + Math.abs(a.cy - b.cy) / RAYS;
    change /= RAYS;
    cost.push(cost[i - 1]! + (live[i]!.t - live[i - 1]!.t) + SHAPE_PULL * change);
  }
  const total = cost[cost.length - 1]!;
  const stations: number[] = [];
  for (let r = 0; r < ringCount; r++) {
    const want = (total * r) / (ringCount - 1);
    let j = 0;
    while (j < cost.length - 2 && cost[j + 1]! < want) j++;
    const s = (want - cost[j]!) / (cost[j + 1]! - cost[j]! || 1);
    stations.push(live[j]!.t + (live[j + 1]!.t - live[j]!.t) * s);
  }
  // Each ring: perRing nodes at the same shares of the way round, starting straight up.
  const rings: V3[][] = [];
  for (const t of stations) {
    const seg = slice(input, f, t, cutBy(sp, t));
    const o = outline(seg, centreX);
    if (!o) continue;
    let pts2: [number, number][];
    if (symmetric) {
      // Left half, top to bottom, then its mirror (the two centre nodes once each, kept on the centre line).
      // Never past the section itself (a bottom ray through an open floor finds nothing to stop at).
      let yLo = Infinity;
      let yHi = -Infinity;
      for (let k = 1; k < seg.length; k += 2) {
        yLo = Math.min(yLo, seg[k]!);
        yHi = Math.max(yHi, seg[k]!);
      }
      const half = resample(o, 0, Math.PI, perRing / 2 + 1).map(([x, y], i, all): [number, number] => {
        if (i === 0 || i === all.length - 1) return [0, Math.min(yHi, Math.max(yLo, onCentre(seg, y) ?? snap(seg, 0, y)[1]))];
        const [sx, sy] = snap(seg, x, y);
        return [Math.max(0, sx), sy];
      });
      pts2 = [...half, ...half.slice(1, -1).reverse().map(([x, y]): [number, number] => [-x, y])];
    } else {
      pts2 = resample(o, 0, Math.PI * 2, perRing + 1)
        .slice(0, perRing)
        .map(([x, y]) => snap(seg, x, y));
    }
    rings.push(pts2.map(([x, y]) => [f.a[0] * t + f.b1[0] * x + f.b2[0] * y, f.a[1] * t + f.b1[1] * x + f.b2[1] * y, f.a[2] * t + f.b1[2] * x + f.b2[2] * y]));
  }
  if (rings.length < 2) return input;
  const K = rings[0]!.length;
  const positions = new Float32Array(rings.length * K * 3);
  rings.forEach((ring, i) => ring.forEach((p, k) => positions.set(p, (i * K + k) * 3)));
  const id = (i: number, k: number) => i * K + (((k % K) + K) % K);
  const index: number[] = [];
  for (let i = 0; i + 1 < rings.length; i++)
    for (let k = 0; k < K; k++) {
      const a = id(i, k);
      const b = id(i, k + 1);
      const c = id(i + 1, k + 1);
      const d = id(i + 1, k);
      index.push(a, b, c, a, c, d);
    }
  // The two end rings closed: a fan across each opening.
  for (const i of [0, rings.length - 1]) for (let k = 1; k + 1 < K; k++) index.push(id(i, 0), id(i, k), id(i, k + 1));
  // Cross ties inside each ring, as the game's bodies have through the cabin: each node to the one
  // opposite it, and (symmetric parts) each left node to its right twin.
  const extraEdges: [number, number][] = [];
  for (let i = 0; i < rings.length; i++)
    for (let k = 0; k < K / 2; k++) {
      extraEdges.push([id(i, k), id(i, k + K / 2)]);
      if (symmetric && k > 0) extraEdges.push([id(i, k), id(i, K - k)]);
    }
  return { positions, index: Uint32Array.from(index), extraEdges };
}

// ---------------------------------------------------------------- curved panels: open arcs swept along the part

/**
 * The arc of a curved panel's cross-section seen from an eye inside the car: the stretch of
 * directions that meet the panel (the largest run of misses is the open side), points spread evenly
 * along it from one end to the other. Gaps inside the stretch (a small hole) are bridged.
 */
function arc(seg: number[], eye: [number, number], count: number): { pts: [number, number][]; length: number } | null {
  const h = rayHits(seg, null, eye);
  if (!h || h.share < 2 / RAYS) return null;
  const r = h.r;
  // The open side: the longest circular run of misses.
  let bestStart = -1;
  let bestLen = 0;
  for (let k = 0; k < RAYS; k++) {
    if (!Number.isNaN(r[k]!) || !Number.isNaN(r[(k + RAYS - 1) % RAYS]!) === false) {
      // only runs starting at a miss after a hit
    }
    if (Number.isNaN(r[k]!) && !Number.isNaN(r[(k + RAYS - 1) % RAYS]!)) {
      let len = 0;
      while (len < RAYS && Number.isNaN(r[(k + len) % RAYS]!)) len++;
      if (len > bestLen) {
        bestLen = len;
        bestStart = k;
      }
    }
  }
  // Hits from the end of the open side round to its start.
  const first = bestStart < 0 ? 0 : (bestStart + bestLen) % RAYS;
  const span = bestStart < 0 ? RAYS : RAYS - bestLen;
  const ks: number[] = [];
  for (let i = 0; i < span; i++) ks.push((first + i) % RAYS);
  // Bridge inner misses.
  const rr = ks.map((k) => r[k]!);
  for (let i = 0; i < rr.length; i++) {
    if (!Number.isNaN(rr[i]!)) continue;
    let a = i;
    let b = i;
    while (a >= 0 && Number.isNaN(rr[a]!)) a--;
    while (b < rr.length && Number.isNaN(rr[b]!)) b++;
    rr[i] = a < 0 ? rr[b]! : b >= rr.length ? rr[a]! : rr[a]! + ((rr[b]! - rr[a]!) * (i - a)) / (b - a);
  }
  const poly: [number, number][] = ks.map((k, i) => {
    const th = (k / RAYS) * Math.PI * 2;
    return [h.cx + Math.sin(th) * rr[i]!, h.cy + Math.cos(th) * rr[i]!];
  });
  const cum = [0];
  for (let i = 1; i < poly.length; i++) cum.push(cum[i - 1]! + Math.hypot(poly[i]![0] - poly[i - 1]![0], poly[i]![1] - poly[i - 1]![1]));
  const total = cum[cum.length - 1]!;
  if (poly.length < 2 || !(total > 0)) return null;
  const pts: [number, number][] = [];
  let j = 0;
  for (let i = 0; i < count; i++) {
    const want = count === 1 ? 0 : (total * i) / (count - 1);
    while (j < cum.length - 2 && cum[j + 1]! < want) j++;
    const s = (want - cum[j]!) / (cum[j + 1]! - cum[j]! || 1);
    pts.push([poly[j]![0] + (poly[j + 1]![0] - poly[j]![0]) * s, poly[j]![1] + (poly[j + 1]![1] - poly[j]![1]) * s]);
  }
  return { pts, length: total };
}

/** Where the eye sits for a cross-section: towards the middle of the car from the section, about its own size in. */
function eyeFor(seg: number[], f: Frame): [number, number] {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < seg.length; i += 2) {
    x0 = Math.min(x0, seg[i]!);
    x1 = Math.max(x1, seg[i]!);
    y0 = Math.min(y0, seg[i + 1]!);
    y1 = Math.max(y1, seg[i + 1]!);
  }
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const middle: V3 = [0, 0, 0.5];
  let dx = dot(middle, f.b1) - cx;
  let dy = dot(middle, f.b2) - cy;
  const l = Math.hypot(dx, dy);
  if (l < 1e-3) {
    dx = 0;
    dy = -1;
  } else {
    dx /= l;
    dy /= l;
  }
  const size = Math.max(0.2, Math.hypot(x1 - x0, y1 - y0));
  return [cx + dx * size, cy + dy * size];
}

function curvedSweep(input: ProxyMesh, target: number, symmetric: boolean): ProxyMesh {
  // Symmetric panels sweep across the car (stations paired about the centre line); others along their length.
  let f: Frame;
  if (symmetric) f = { a: [1, 0, 0], b1: [0, 1, 0], b2: [0, 0, 1] };
  else {
    const { axes } = principalAxes(input.positions);
    f = { a: axes[0]!, b1: axes[1]!, b2: norm(cross(axes[0]!, axes[1]!)) };
  }
  const sp = spans(input, f.a);
  let t0 = Infinity;
  let t1 = -Infinity;
  for (let i = 0; i < sp.lo.length; i++) {
    t0 = Math.min(t0, sp.lo[i]!);
    t1 = Math.max(t1, sp.hi[i]!);
  }
  if (symmetric) {
    t1 = Math.max(Math.abs(t0), Math.abs(t1));
    t0 = -t1;
  }
  const length = t1 - t0;
  if (!(length > 1e-4)) return input;
  const edge = length * 0.01;
  // Probe: how long the arcs are.
  let sum = 0;
  let live = 0;
  for (let i = 0; i < 9; i++) {
    const t = t0 + edge + ((length - 2 * edge) * i) / 8;
    const seg = slice(input, f, t, cutBy(sp, t));
    const a = seg.length >= 8 ? arc(seg, eyeFor(seg, f), 2) : null;
    if (a) {
      sum += a.length;
      live++;
    }
  }
  if (!live) return input;
  const arcLength = sum / live;
  const sized = fit(length, arcLength, target, symmetric);
  const perArc = sized.per;
  let stations: number[];
  if (symmetric) {
    const half = (sized.stations - 1) / 2;
    const pos: number[] = [];
    for (let i = 0; i <= half; i++) pos.push(i === half ? t1 - edge : (t1 * i) / half);
    stations = [...pos.slice(1).reverse().map((x) => -x), ...pos];
  } else {
    const count = sized.stations;
    stations = Array.from({ length: count }, (_, i) => t0 + edge + ((length - 2 * edge) * i) / (count - 1));
  }
  const toWorld = (t: number, x: number, y: number): V3 => [f.a[0] * t + f.b1[0] * x + f.b2[0] * y, f.a[1] * t + f.b1[1] * x + f.b2[1] * y, f.a[2] * t + f.b1[2] * x + f.b2[2] * y];
  const rows: (V3[] | null)[] = stations.map(() => null);
  stations.forEach((t, i) => {
    if (symmetric && t < 0) return; // mirrored below
    const seg = slice(input, f, t, cutBy(sp, t));
    if (seg.length < 8) return;
    const a = arc(seg, eyeFor(seg, f), perArc);
    if (a) rows[i] = a.pts.map(([x, y]) => toWorld(t, x, y));
  });
  if (symmetric)
    stations.forEach((t, i) => {
      if (t >= 0) return;
      const twin = stations.findIndex((u) => Math.abs(u + t) < 1e-9);
      const src = twin >= 0 ? rows[twin] : null;
      if (src) rows[i] = src.map((p): V3 => [-p[0], p[1], p[2]]);
    });
  const positions: number[] = [];
  const ids: (number[] | null)[] = rows.map((row) => {
    if (!row) return null;
    return row.map((p) => {
      positions.push(p[0], p[1], p[2]);
      return positions.length / 3 - 1;
    });
  });
  const index: number[] = [];
  for (let i = 0; i + 1 < ids.length; i++) {
    const a = ids[i];
    const b = ids[i + 1];
    if (!a || !b) continue;
    for (let k = 0; k + 1 < perArc; k++) index.push(a[k]!, a[k + 1]!, b[k + 1]!, a[k]!, b[k + 1]!, b[k]!);
  }
  if (positions.length < 12 || !index.length) return input;
  // Rigidifiers too: a thin curved strip (a side skirt, a lip spoiler) bends under its own weight.
  const extraEdges: [number, number][] = [];
  const { center, axes } = principalAxes(Float32Array.from(positions));
  let nrm: V3 = axes[2]!;
  if (dot(nrm, sub(center, [0, 0, 0.5])) < 0) nrm = [-nrm[0], -nrm[1], -nrm[2]];
  rigidify(positions, extraEdges, nrm, axes[0]!, axes[1]!, symmetric);
  return { positions: Float32Array.from(positions), index: Uint32Array.from(index), extraEdges };
}

// ---------------------------------------------------------------- panels: rows and columns

/** Fine raster of the panel seen face on (cells per side): its outline and outer face. */
const RASTER = 160;

function panelGrid(input: ProxyMesh, target: number, symmetric: boolean): ProxyMesh {
  const p = input.positions;
  const idx = input.index;
  const { center, axes } = principalAxes(p);
  // u across the car for a centred part (so columns pair up left and right), else the longest axis.
  let u: V3 = symmetric ? [1, 0, 0] : axes[0]!;
  let nrm: V3 = axes[2]!;
  if (symmetric) {
    // The panel's face direction with its X part removed, then v completes the frame.
    nrm = norm([0, axes[2]![1], axes[2]![2]]);
    if (!Number.isFinite(nrm[1])) nrm = [0, 0, 1];
  }
  // Outward: away from the middle of the car (and from the ground for a part near the middle).
  const away = sub(center, [0, 0, 0.5]);
  if (dot(nrm, away) < 0) nrm = [-nrm[0], -nrm[1], -nrm[2]];
  let v = norm(cross(nrm, u));
  if (!symmetric) u = norm(cross(v, nrm));
  if (!Number.isFinite(v[0])) v = axes[1]!;
  // Project to (u, v), the height along nrm.
  const nv = p.length / 3;
  const pu = new Float64Array(nv);
  const pv = new Float64Array(nv);
  const pn = new Float64Array(nv);
  let u0 = Infinity;
  let u1 = -Infinity;
  let v0 = Infinity;
  let v1 = -Infinity;
  for (let i = 0; i < nv; i++) {
    const q: V3 = [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];
    pu[i] = dot(q, u);
    pv[i] = dot(q, v);
    pn[i] = dot(q, nrm);
    u0 = Math.min(u0, pu[i]!);
    u1 = Math.max(u1, pu[i]!);
    v0 = Math.min(v0, pv[i]!);
    v1 = Math.max(v1, pv[i]!);
  }
  if (symmetric) {
    const w = Math.max(Math.abs(u0), Math.abs(u1));
    u0 = -w;
    u1 = w;
  }
  const W = u1 - u0;
  const H = v1 - v0;
  if (!(W > 1e-4 && H > 1e-4)) return input;
  const cell = Math.max(W, H) / RASTER;
  const cw = Math.max(1, Math.ceil(W / cell));
  const ch = Math.max(1, Math.ceil(H / cell));
  // z-buffer: the outermost face over each cell.
  const height = new Float64Array(cw * ch).fill(-Infinity);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]!;
    const b = idx[t + 1]!;
    const c = idx[t + 2]!;
    const xs = [(pu[a]! - u0) / cell, (pu[b]! - u0) / cell, (pu[c]! - u0) / cell];
    const ys = [(pv[a]! - v0) / cell, (pv[b]! - v0) / cell, (pv[c]! - v0) / cell];
    const zs = [pn[a]!, pn[b]!, pn[c]!];
    const x0 = Math.max(0, Math.floor(Math.min(...xs)));
    const x1 = Math.min(cw - 1, Math.ceil(Math.max(...xs)));
    const y0 = Math.max(0, Math.floor(Math.min(...ys)));
    const y1 = Math.min(ch - 1, Math.ceil(Math.max(...ys)));
    const det = (ys[1]! - ys[2]!) * (xs[0]! - xs[2]!) + (xs[2]! - xs[1]!) * (ys[0]! - ys[2]!);
    if (Math.abs(det) < 1e-12) {
      // Edge-on to the face: mark the cells it crosses at its outermost height.
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) height[y * cw + x] = Math.max(height[y * cw + x]!, Math.max(...zs));
      continue;
    }
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const l0 = ((ys[1]! - ys[2]!) * (px - xs[2]!) + (xs[2]! - xs[1]!) * (py - ys[2]!)) / det;
        const l1 = ((ys[2]! - ys[0]!) * (px - xs[2]!) + (xs[0]! - xs[2]!) * (py - ys[2]!)) / det;
        const l2 = 1 - l0 - l1;
        const e = -0.6 / Math.max(1, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
        if (l0 < e || l1 < e || l2 < e) continue;
        const z = l0 * zs[0]! + l1 * zs[1]! + l2 * zs[2]!;
        if (z > height[y * cw + x]!) height[y * cw + x] = z;
      }
  }
  let covered = 0;
  for (let i = 0; i < height.length; i++) if (height[i]! > -Infinity) covered++;
  if (covered < 4) return input;
  const area = covered * cell * cell;
  const spacing = Math.sqrt(area / target);
  const step = Math.max(1, spacing / cell);
  const has = (x: number, y: number) => x >= 0 && y >= 0 && x < cw && y < ch && height[y * cw + x]! > -Infinity;
  // Grid lines: rows along v, columns along u (symmetric parts: columns paired about the centre line).
  const rowsAt: number[] = [];
  const rows = Math.max(2, Math.round(ch / step) + 1);
  for (let j = 0; j < rows; j++) rowsAt.push(Math.min(ch - 1, Math.round(((ch - 1) * j) / (rows - 1))));
  const colsAt: number[] = [];
  if (symmetric) {
    const mid = (cw - 1) / 2;
    const halfCols = Math.max(1, Math.round(mid / step));
    for (let i = -halfCols; i <= halfCols; i++) colsAt.push(Math.round(mid + (mid * i) / halfCols));
  } else {
    const cols = Math.max(2, Math.round(cw / step) + 1);
    for (let i = 0; i < cols; i++) colsAt.push(Math.min(cw - 1, Math.round(((cw - 1) * i) / (cols - 1))));
  }
  // A node where the grid point is on the panel; a row's first and last node moved out to the edge.
  const nodeAt = new Int32Array(rowsAt.length * colsAt.length).fill(-1);
  const positions: number[] = [];
  const centreCol = symmetric ? (colsAt.length - 1) / 2 : -1;
  const put = (x: number, y: number, onCentre = false): number => {
    // The centre column sits exactly on the centre line (its cell is half a cell off when the raster is even).
    const uu = onCentre ? 0 : u0 + (x + 0.5) * cell;
    const vv = v0 + (y + 0.5) * cell;
    const hh = height[y * cw + x]!;
    positions.push(u[0] * uu + v[0] * vv + nrm[0] * hh, u[1] * uu + v[1] * vv + nrm[1] * hh, u[2] * uu + v[2] * vv + nrm[2] * hh);
    return positions.length / 3 - 1;
  };
  const mirrorCol = (ci: number) => colsAt.length - 1 - ci;
  for (let rj = 0; rj < rowsAt.length; rj++) {
    const y = rowsAt[rj]!;
    const inRow = colsAt.map((x) => has(x, y));
    // The edge of the panel along this row, between a grid point on it and the next one off it.
    const edgeTowards = (from: number, to: number): number => {
      const dir = Math.sign(to - from);
      let x = from;
      while (x + dir !== to && has(x + dir, y)) x += dir;
      return x;
    };
    for (let ci = 0; ci < colsAt.length; ci++) {
      if (symmetric && ci > centreCol) continue; // the right half is the left's mirror
      let x = colsAt[ci]!;
      if (!inRow[ci]) {
        // Off the panel: a node at the edge if a neighbour on the row is on it.
        const left = ci > 0 && inRow[ci - 1];
        const right = ci + 1 < colsAt.length && inRow[ci + 1];
        if (!left && !right) continue;
        x = left ? edgeTowards(colsAt[ci - 1]!, x) : edgeTowards(colsAt[ci + 1]!, x);
        if (!has(x, y)) continue;
        if (left && right) continue; // a hole narrower than a cell: leave it
      }
      nodeAt[rj * colsAt.length + ci] = put(x, y, ci === centreCol && x === colsAt[ci]);
    }
    if (symmetric) {
      // Mirror the left half's nodes across the centre line (u is +X).
      for (let ci = 0; ci < colsAt.length; ci++) {
        const m = mirrorCol(ci);
        if (m <= ci || nodeAt[rj * colsAt.length + ci]! < 0 || nodeAt[rj * colsAt.length + m]! >= 0) continue;
        const src = nodeAt[rj * colsAt.length + ci]! * 3;
        positions.push(-positions[src]!, positions[src + 1]!, positions[src + 2]!);
        nodeAt[rj * colsAt.length + m] = positions.length / 3 - 1;
      }
    }
  }
  // Quads between neighbouring grid points: two triangles, or one where a corner is missing.
  const index: number[] = [];
  const at = (rj: number, ci: number) => nodeAt[rj * colsAt.length + ci]!;
  for (let rj = 0; rj + 1 < rowsAt.length; rj++)
    for (let ci = 0; ci + 1 < colsAt.length; ci++) {
      const q = [at(rj, ci), at(rj, ci + 1), at(rj + 1, ci + 1), at(rj + 1, ci)];
      const ok = q.filter((x) => x >= 0);
      if (ok.length === 4) index.push(q[0]!, q[1]!, q[2]!, q[0]!, q[2]!, q[3]!);
      else if (ok.length === 3) index.push(ok[0]!, ok[1]!, ok[2]!);
    }
  // A row or column that met no neighbour still needs beams: neighbours along each row and column
  // (never across a gap, such as a window opening).
  const extraEdges: [number, number][] = [];
  for (let rj = 0; rj < rowsAt.length; rj++)
    for (let ci = 0; ci + 1 < colsAt.length; ci++) if (at(rj, ci) >= 0 && at(rj, ci + 1) >= 0) extraEdges.push([at(rj, ci), at(rj, ci + 1)]);
  for (let ci = 0; ci < colsAt.length; ci++)
    for (let rj = 0; rj + 1 < rowsAt.length; rj++) if (at(rj, ci) >= 0 && at(rj + 1, ci) >= 0) extraEdges.push([at(rj, ci), at(rj + 1, ci)]);
  if (positions.length < 12) return input;
  rigidify(positions, extraEdges, nrm, u, v, symmetric);
  return { positions: Float32Array.from(positions), index: Uint32Array.from(index), extraEdges };
}

/**
 * Rigidifiers, as the game's doors and hoods have: a flat sheet of nodes has no stiffness out of
 * its plane, so it droops like cloth. A few nodes set back from the panel (inward, along `nrm`'s
 * opposite) and tied to every panel node make it a shallow pyramid that holds its shape. One for a
 * squat panel; more spaced along a long one (a side skirt), tied to each other in a row.
 */
function rigidify(positions: number[], edges: [number, number][], nrm: V3, u: V3, v: V3, symmetric: boolean): void {
  const count = positions.length / 3;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let i = 0; i < count; i++) {
    cx += positions[i * 3]!;
    cy += positions[i * 3 + 1]!;
    cz += positions[i * 3 + 2]!;
  }
  // A centred part's rigidifiers sit on (or pair about) the centre line, as its nodes do.
  const c: V3 = [symmetric ? 0 : cx / count, cy / count, cz / count];
  if (symmetric) {
    nrm = norm([0, nrm[1], nrm[2]]);
    if (!Number.isFinite(nrm[1])) nrm = [0, 0, 1];
  }
  const along = (a: V3) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < count; i++) {
      const d = (positions[i * 3]! - c[0]) * a[0] + (positions[i * 3 + 1]! - c[1]) * a[1] + (positions[i * 3 + 2]! - c[2]) * a[2];
      lo = Math.min(lo, d);
      hi = Math.max(hi, d);
    }
    return { lo, hi, len: hi - lo };
  };
  const su = along(u);
  const sv = along(v);
  const short = su.len >= sv.len ? sv.len : su.len;
  let [long, ls] = su.len >= sv.len ? [u, su] : [v, sv];
  if (symmetric) {
    // Across the car exactly, or along it on the centre line: never a little off to one side.
    const across = Math.abs(long[0]) >= 0.7;
    const fixed = across ? ([1, 0, 0] as V3) : norm([0, long[1], long[2]]);
    if (Number.isFinite(fixed[0]) && Number.isFinite(fixed[1])) {
      long = fixed;
      ls = along(long);
      if (across) ls = { lo: -Math.max(-ls.lo, ls.hi), hi: Math.max(-ls.lo, ls.hi), len: 2 * Math.max(-ls.lo, ls.hi) };
    }
  }
  const n = Math.max(1, Math.min(4, Math.round(ls.len / Math.max(0.3, 2 * short))));
  // Set back by about a third of the short side (a hood's rigidifier sits ~15 cm under it).
  const depth = Math.min(0.25, Math.max(0.06, 0.35 * Math.max(short, ls.len / (2 * n))));
  const first = count;
  for (let k = 0; k < n; k++) {
    const t = n === 1 ? (ls.lo + ls.hi) / 2 : ls.lo + ((k + 0.5) / n) * ls.len;
    positions.push(c[0] + long[0] * t - nrm[0] * depth, c[1] + long[1] * t - nrm[1] * depth, c[2] + long[2] * t - nrm[2] * depth);
    if (k > 0) edges.push([first + k - 1, first + k]);
  }
  const step = ls.len / n;
  for (let i = 0; i < count; i++) {
    const d = (positions[i * 3]! - c[0]) * long[0] + (positions[i * 3 + 1]! - c[1]) * long[1] + (positions[i * 3 + 2]! - c[2]) * long[2];
    const f = n === 1 ? 0 : (d - ls.lo) / step - 0.5;
    const k0 = Math.max(0, Math.min(n - 1, Math.floor(f)));
    edges.push([i, first + k0]);
    // Between two rigidifiers: tied to both, so the panel bends as one piece.
    if (n > 1 && f > k0 && k0 + 1 < n) edges.push([i, first + k0 + 1]);
  }
}
