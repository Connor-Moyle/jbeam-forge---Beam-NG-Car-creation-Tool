import { MeshoptSimplifier } from 'meshoptimizer/simplifier';

/**
 * Mesh simplification for the proxy builders: meshoptimizer where WebAssembly runs, and the same
 * jobs in plain JavaScript where it doesn't. BeamNG 0.40 runs its interface without WebAssembly
 * (and without a just-in-time compiler), so inside the game only the plain version works: it
 * remembers where it got to, since callers ask for the same mesh smaller and smaller.
 */

export type SimplifyFlag = 'LockBorder' | 'Prune';

let forced: boolean | null = null;

/** For tests: true = always the plain version, null = whichever this place can run. */
export function forcePlainSimplifier(on: boolean | null): void {
  forced = on;
}

export function plainSimplifier(): boolean {
  return forced ?? !MeshoptSimplifier.supported;
}

export const simplifierReady: Promise<void> = MeshoptSimplifier.supported ? MeshoptSimplifier.ready : Promise.resolve();

/** A shorter index list over the same vertices, near `targetIndices` long when the shape allows it. */
export function simplify(index: Uint32Array, positions: Float32Array, targetIndices: number, flags: SimplifyFlag[]): Uint32Array {
  if (!plainSimplifier()) return MeshoptSimplifier.simplify(index, positions, 3, targetIndices, 1, flags)[0];
  return plainSimplify(index, positions, targetIndices, flags);
}

/** Like simplify, by merging nearby vertices: always gets there, at some cost to the shape. */
export function simplifySloppy(index: Uint32Array, positions: Float32Array, targetIndices: number): Uint32Array {
  if (!plainSimplifier()) return MeshoptSimplifier.simplifySloppy(index, positions, 3, null, targetIndices, 1)[0];
  return plainSloppy(index, positions, targetIndices);
}

// ---------------------------------------------------------------- edge collapse by quadric error

class Collapser {
  private readonly tris: Uint32Array;
  private readonly alive: Uint8Array;
  private readonly around: number[][];
  private readonly q: Float64Array;
  private readonly gone: Uint8Array;
  private readonly stamp: Uint32Array;
  private readonly border: Uint8Array;
  // A binary heap of collapses (from → to), cheapest first; stale ones are skipped by their stamps.
  private readonly heap: { cost: number; from: number; to: number; sf: number; st: number }[] = [];
  count: number;

  constructor(
    index: Uint32Array,
    private readonly p: Float32Array,
    private readonly lockBorder: boolean,
  ) {
    const n = p.length / 3;
    this.tris = index.slice();
    this.count = index.length / 3;
    this.alive = new Uint8Array(this.count).fill(1);
    this.around = Array.from({ length: n }, () => []);
    this.q = new Float64Array(n * 10);
    this.gone = new Uint8Array(n);
    this.stamp = new Uint32Array(n);
    this.border = new Uint8Array(n);
    const uses = new Map<number, number>();
    for (let t = 0; t < this.count; t++) {
      const tri = [this.tris[t * 3]!, this.tris[t * 3 + 1]!, this.tris[t * 3 + 2]!] as const;
      const normal = this.normal(tri[0], tri[1], tri[2]);
      const area = Math.hypot(...normal);
      for (let k = 0; k < 3; k++) {
        this.around[tri[k]!]!.push(t);
        const key = edgeKey(tri[k]!, tri[(k + 1) % 3]!, n);
        uses.set(key, (uses.get(key) ?? 0) + 1);
        if (area > 0) this.addPlane(tri[k]!, normal[0] / area, normal[1] / area, normal[2] / area, tri[0], area);
      }
    }
    // An open edge is held by a steep plane through it, so outlines keep their shape.
    for (let t = 0; t < this.count; t++) {
      for (let k = 0; k < 3; k++) {
        const a = this.tris[t * 3 + k]!;
        const b = this.tris[t * 3 + ((k + 1) % 3)]!;
        if (uses.get(edgeKey(a, b, n)) !== 1) continue;
        this.border[a] = this.border[b] = 1;
        const c = this.tris[t * 3 + ((k + 2) % 3)]!;
        const nrm = this.normal(a, b, c);
        const ex = p[b * 3]! - p[a * 3]!, ey = p[b * 3 + 1]! - p[a * 3 + 1]!, ez = p[b * 3 + 2]! - p[a * 3 + 2]!;
        const px = ey * nrm[2] - ez * nrm[1], py = ez * nrm[0] - ex * nrm[2], pz = ex * nrm[1] - ey * nrm[0];
        const len = Math.hypot(px, py, pz);
        if (!(len > 0)) continue;
        const weight = 10 * (ex * ex + ey * ey + ez * ez);
        this.addPlane(a, px / len, py / len, pz / len, a, weight);
        this.addPlane(b, px / len, py / len, pz / len, a, weight);
      }
    }
    for (const key of uses.keys()) this.offer(Math.floor(key / n), key % n);
  }

  private normal(a: number, b: number, c: number): [number, number, number] {
    const p = this.p;
    const ux = p[b * 3]! - p[a * 3]!, uy = p[b * 3 + 1]! - p[a * 3 + 1]!, uz = p[b * 3 + 2]! - p[a * 3 + 2]!;
    const vx = p[c * 3]! - p[a * 3]!, vy = p[c * 3 + 1]! - p[a * 3 + 1]!, vz = p[c * 3 + 2]! - p[a * 3 + 2]!;
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  }

  private addPlane(v: number, a: number, b: number, c: number, on: number, w: number): void {
    const d = -(a * this.p[on * 3]! + b * this.p[on * 3 + 1]! + c * this.p[on * 3 + 2]!);
    const q = this.q;
    const o = v * 10;
    q[o]! += w * a * a; q[o + 1]! += w * a * b; q[o + 2]! += w * a * c; q[o + 3]! += w * a * d;
    q[o + 4]! += w * b * b; q[o + 5]! += w * b * c; q[o + 6]! += w * b * d;
    q[o + 7]! += w * c * c; q[o + 8]! += w * c * d; q[o + 9]! += w * d * d;
  }

  /** The error of both vertices' planes with them at `at`. */
  private cost(a: number, b: number, at: number): number {
    const x = this.p[at * 3]!, y = this.p[at * 3 + 1]!, z = this.p[at * 3 + 2]!;
    const q = this.q;
    let sum = 0;
    for (const v of [a, b]) {
      const o = v * 10;
      sum += q[o]! * x * x + 2 * q[o + 1]! * x * y + 2 * q[o + 2]! * x * z + 2 * q[o + 3]! * x + q[o + 4]! * y * y + 2 * q[o + 5]! * y * z + 2 * q[o + 6]! * y + q[o + 7]! * z * z + 2 * q[o + 8]! * z + q[o + 9]!;
    }
    return Math.max(0, sum);
  }

  /** How many triangles both vertices are in (1 = an open edge). */
  private shared(a: number, b: number): number {
    let n = 0;
    for (const t of this.around[a]!) if (this.alive[t] && this.has(t, b)) n++;
    return n;
  }

  private has(t: number, v: number): boolean {
    return this.tris[t * 3] === v || this.tris[t * 3 + 1] === v || this.tris[t * 3 + 2] === v;
  }

  private offer(a: number, b: number): void {
    // An open edge's vertex only slides along open edges, and not at all when borders are locked.
    const may = (v: number) => !this.border[v] || (!this.lockBorder && this.border[a] === 1 && this.border[b] === 1 && this.shared(a, b) === 1);
    const ab = may(a) ? this.cost(a, b, b) : Infinity;
    const ba = may(b) ? this.cost(a, b, a) : Infinity;
    if (ab === Infinity && ba === Infinity) return;
    const [from, to, cost] = ab <= ba ? [a, b, ab] : [b, a, ba];
    this.push({ cost, from, to, sf: this.stamp[from]!, st: this.stamp[to]! });
  }

  private push(e: (typeof this.heap)[number]): void {
    const h = this.heap;
    let i = h.length;
    h.push(e);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (h[up]!.cost <= e.cost) break;
      h[i] = h[up]!;
      i = up;
    }
    h[i] = e;
  }

  private pop(): (typeof this.heap)[number] | undefined {
    const h = this.heap;
    const top = h[0];
    const last = h.pop();
    if (!h.length || !last) return top;
    let i = 0;
    for (;;) {
      let c = i * 2 + 1;
      if (c >= h.length) break;
      if (c + 1 < h.length && h[c + 1]!.cost < h[c]!.cost) c++;
      if (h[c]!.cost >= last.cost) break;
      h[i] = h[c]!;
      i = c;
    }
    h[i] = last;
    return top;
  }

  private neighbours(v: number): Set<number> {
    const out = new Set<number>();
    for (const t of this.around[v]!) {
      if (!this.alive[t]) continue;
      for (let k = 0; k < 3; k++) if (this.tris[t * 3 + k] !== v) out.add(this.tris[t * 3 + k]!);
    }
    return out;
  }

  /** Whether moving `from` onto `to` keeps the surface whole and no triangle turns over. */
  private allowed(from: number, to: number): boolean {
    const nTo = this.neighbours(to);
    let common = 0;
    for (const v of this.neighbours(from)) if (nTo.has(v)) common++;
    if (common > this.shared(from, to)) return false;
    for (const t of this.around[from]!) {
      if (!this.alive[t] || this.has(t, to)) continue;
      const [a, b, c] = [this.tris[t * 3]!, this.tris[t * 3 + 1]!, this.tris[t * 3 + 2]!];
      const was = this.normal(a, b, c);
      const now = this.normal(a === from ? to : a, b === from ? to : b, c === from ? to : c);
      const dot = was[0] * now[0] + was[1] * now[1] + was[2] * now[2];
      if (dot <= 0.1 * Math.hypot(...was) * Math.hypot(...now)) return false;
    }
    return true;
  }

  /** Collapse until this many triangles are left, or nothing more can go. */
  run(target: number): void {
    while (this.count > target) {
      const e = this.pop();
      if (!e) return;
      const { from, to } = e;
      if (this.gone[from] || this.gone[to] || this.stamp[from] !== e.sf || this.stamp[to] !== e.st || !this.allowed(from, to)) continue;
      for (const t of this.around[from]!) {
        if (!this.alive[t]) continue;
        if (this.has(t, to)) {
          this.alive[t] = 0;
          this.count--;
          continue;
        }
        for (let k = 0; k < 3; k++) if (this.tris[t * 3 + k] === from) this.tris[t * 3 + k] = to;
        this.around[to]!.push(t);
      }
      this.around[to] = this.around[to]!.filter((t) => this.alive[t]);
      this.around[from] = [];
      this.gone[from] = 1;
      for (let k = 0; k < 10; k++) this.q[to * 10 + k]! += this.q[from * 10 + k]!;
      this.stamp[to]++;
      for (const v of this.neighbours(to)) this.offer(to, v);
    }
  }

  index(): Uint32Array {
    const out = new Uint32Array(this.count * 3);
    let o = 0;
    for (let t = 0; t < this.alive.length; t++) if (this.alive[t]) for (let k = 0; k < 3; k++) out[o++] = this.tris[t * 3 + k]!;
    return out;
  }
}

function edgeKey(a: number, b: number, n: number): number {
  return a < b ? a * n + b : b * n + a;
}

// The collapse in progress for a mesh, by whether its borders are locked: a smaller target carries on.
const progress = new WeakMap<Uint32Array, { positions: Float32Array; locked?: Collapser; free?: Collapser }>();

function plainSimplify(index: Uint32Array, positions: Float32Array, targetIndices: number, flags: SimplifyFlag[]): Uint32Array {
  const target = Math.max(1, Math.floor(targetIndices / 3));
  if (index.length / 3 <= target) return index.slice();
  let known = progress.get(index);
  if (!known || known.positions !== positions) progress.set(index, (known = { positions }));
  const key = flags.includes('LockBorder') ? 'locked' : 'free';
  let c = known[key];
  if (!c || c.count < target) known[key] = c = new Collapser(index, positions, key === 'locked');
  c.run(target);
  const out = c.index();
  return flags.includes('Prune') && out.length / 3 > target ? pruned(out, positions, target) : out;
}

/** Drop the smallest loose pieces until the rest fits (the largest always stays). */
function pruned(index: Uint32Array, positions: Float32Array, target: number): Uint32Array {
  const parent = new Int32Array(positions.length / 3).map((_, i) => i);
  const root = (v: number): number => {
    while (parent[v] !== v) v = parent[v] = parent[parent[v]!]!;
    return v;
  };
  for (let i = 0; i < index.length; i += 3) {
    parent[root(index[i + 1]!)] = root(index[i]!);
    parent[root(index[i + 2]!)] = root(index[i]!);
  }
  const pieces = new Map<number, { tris: number[]; area: number }>();
  const at = (v: number, k: number) => positions[v * 3 + k]!;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i]!, index[i + 1]!, index[i + 2]!];
    const u = [0, 1, 2].map((k) => at(b, k) - at(a, k)) as [number, number, number];
    const w = [0, 1, 2].map((k) => at(c, k) - at(a, k)) as [number, number, number];
    const r = root(a);
    const piece = pieces.get(r) ?? { tris: [], area: 0 };
    piece.tris.push(i);
    piece.area += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]);
    pieces.set(r, piece);
  }
  const kept: number[] = [];
  let n = 0;
  for (const piece of [...pieces.values()].sort((x, y) => y.area - x.area)) {
    if (n > 0 && n + piece.tris.length > target) continue;
    n += piece.tris.length;
    for (const i of piece.tris) kept.push(index[i]!, index[i + 1]!, index[i + 2]!);
  }
  return new Uint32Array(kept);
}

// ---------------------------------------------------------------- vertex clustering

function plainSloppy(index: Uint32Array, positions: Float32Array, targetIndices: number): Uint32Array {
  const lo = [Infinity, Infinity, Infinity];
  let size = 0;
  for (let k = 0; k < 3; k++) {
    let hi = -Infinity;
    for (let i = k; i < positions.length; i += 3) {
      lo[k] = Math.min(lo[k]!, positions[i]!);
      hi = Math.max(hi, positions[i]!);
    }
    size = Math.max(size, hi - lo[k]!);
  }
  if (!(size > 0)) return new Uint32Array();
  const at = (cells: number): Uint32Array => {
    // Every vertex becomes the first one found in its cell.
    const first = new Map<number, number>();
    const remap = new Uint32Array(positions.length / 3);
    for (let v = 0; v < remap.length; v++) {
      const c = [0, 1, 2].map((k) => Math.min(cells - 1, Math.floor(((positions[v * 3 + k]! - lo[k]!) / size) * cells)));
      const key = c[0]! + cells * (c[1]! + cells * c[2]!);
      const was = first.get(key);
      if (was === undefined) first.set(key, v);
      remap[v] = was ?? v;
    }
    const out: number[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [remap[index[i]!]!, remap[index[i + 1]!]!, remap[index[i + 2]!]!];
      if (a === b || b === c || a === c) continue;
      const key = [a, b, c].sort((x, y) => x - y).join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(a, b, c);
    }
    return new Uint32Array(out);
  };
  // The finest grid that fits the target.
  let best: Uint32Array = new Uint32Array();
  for (let low = 1, high = 1024; low <= high; ) {
    const mid = (low + high) >> 1;
    const out = at(mid);
    if (out.length <= targetIndices) {
      if (out.length >= best.length) best = out;
      low = mid + 1;
    } else high = mid - 1;
  }
  return best;
}
