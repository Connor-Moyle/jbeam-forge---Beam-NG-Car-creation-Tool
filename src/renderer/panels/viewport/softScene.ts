import type { BufferGeometry } from 'three';
import { simplifySloppy } from '@shared/proxy/simplify';

/**
 * The 3D view without a graphics card: meshes and structure drawn with the 2D canvas, for places
 * with no WebGL (BeamNG 0.40 switches it off for its screens). Triangles are painted back to
 * front; while the view moves a coarser copy of the meshes is drawn so it keeps up. Everything here
 * is plain arithmetic in BeamNG space (Z up, −Y forward, +X left), without the document or the page.
 */

export type P3 = readonly [number, number, number];

export interface SoftCamera {
  target: [number, number, number];
  /** Degrees round the car: 0 looks at its nose, 90 at its left side. */
  yaw: number;
  /** Degrees above the ground. */
  pitch: number;
  distance: number;
  fov: number;
}

export interface Lens {
  eye: P3;
  right: P3;
  up: P3;
  forward: P3;
  scale: number;
  cx: number;
  cy: number;
}

export const MAX_PITCH = 89.5;
const NEAR = 0.02;

const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function lensOf(c: SoftCamera, width: number, height: number): Lens {
  const yaw = (c.yaw * Math.PI) / 180;
  const pitch = (Math.max(-MAX_PITCH, Math.min(MAX_PITCH, c.pitch)) * Math.PI) / 180;
  const out: P3 = [Math.cos(pitch) * Math.sin(yaw), -Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch)];
  const forward: P3 = [-out[0], -out[1], -out[2]];
  const right: P3 = [Math.cos(yaw), Math.sin(yaw), 0];
  const up: P3 = [right[1] * forward[2] - right[2] * forward[1], right[2] * forward[0] - right[0] * forward[2], right[0] * forward[1] - right[1] * forward[0]];
  return {
    eye: [c.target[0] + out[0] * c.distance, c.target[1] + out[1] * c.distance, c.target[2] + out[2] * c.distance],
    right,
    up,
    forward,
    scale: height / 2 / Math.tan((c.fov * Math.PI) / 360),
    cx: width / 2,
    cy: height / 2,
  };
}

/** Where a point lands on the canvas, or null when it is behind the camera. */
export function project(l: Lens, p: P3): [number, number, number] | null {
  const d: P3 = [p[0] - l.eye[0], p[1] - l.eye[1], p[2] - l.eye[2]];
  const depth = dot(d, l.forward);
  if (depth < NEAR) return null;
  return [l.cx + (l.scale * dot(d, l.right)) / depth, l.cy - (l.scale * dot(d, l.up)) / depth, depth];
}

/** Many points at once: x, y and depth each, depth 0 for what is behind the camera. */
export function projectAll(l: Lens, points: Float32Array): Float32Array {
  const out = new Float32Array(points.length);
  const [ex, ey, ez] = l.eye;
  const [rx, ry, rz] = l.right;
  const [ux, uy, uz] = l.up;
  const [fx, fy, fz] = l.forward;
  const { cx, cy, scale } = l;
  for (let i = 0; i + 2 < points.length; i += 3) {
    const x = points[i]! - ex;
    const y = points[i + 1]! - ey;
    const z = points[i + 2]! - ez;
    const d = x * fx + y * fy + z * fz;
    if (d < NEAR) continue;
    out[i] = cx + (scale * (x * rx + y * ry + z * rz)) / d;
    out[i + 1] = cy - (scale * (x * ux + y * uy + z * uz)) / d;
    out[i + 2] = d;
  }
  return out;
}

/** The direction a canvas point looks in. */
export function rayOf(l: Lens, x: number, y: number): P3 {
  const a = (x - l.cx) / l.scale;
  const b = (l.cy - y) / l.scale;
  const d: P3 = [l.forward[0] + l.right[0] * a + l.up[0] * b, l.forward[1] + l.right[1] * a + l.up[1] * b, l.forward[2] + l.right[2] * a + l.up[2] * b];
  const n = Math.hypot(...d);
  return [d[0] / n, d[1] / n, d[2] / n];
}

/** How far a drag of (dx, dy) pixels moves something `depth` metres away. */
export function dragInView(l: Lens, dx: number, dy: number, depth: number): [number, number, number] {
  const k = depth / l.scale;
  return [0, 1, 2].map((i) => (l.right[i]! * dx - l.up[i]! * dy) * k) as [number, number, number];
}

/** The car's axes nearest the screen's right and up, for moving nodes with the arrow keys. */
export function nudgeAxes(l: Lens): { right: P3; up: P3 } {
  const snap = (v: P3, not = -1): [number, P3] => {
    const k = [0, 1, 2].filter((i) => i !== not).reduce((best, i) => (Math.abs(v[i]!) > Math.abs(v[best]!) ? i : best));
    return [k, [0, 1, 2].map((i) => (i === k ? Math.sign(v[i]!) || 1 : 0)) as unknown as P3];
  };
  const [axis, right] = snap(l.right);
  return { right, up: snap(l.up, axis)[1] };
}

/** The camera moved so the box fills the view. */
export function frameBox(c: SoftCamera, min: P3, max: P3, aspect: number): SoftCamera {
  if (!(min[0] <= max[0])) return c;
  const radius = Math.max(0.05, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2);
  const half = (c.fov * Math.PI) / 360;
  const narrow = Math.min(half, Math.atan(Math.tan(half) * Math.max(0.1, aspect)));
  return { ...c, target: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], distance: (radius / Math.sin(narrow)) * 0.85 };
}

// ---------------------------------------------------------------- triangles

/** A mesh ready to draw: 9 corner numbers and a normal per triangle. */
export interface Soup {
  count: number;
  corners: Float32Array;
  normals: Float32Array;
  /** Material slot of each triangle. */
  slots: Uint8Array;
  min: P3;
  max: P3;
}

export function soupFrom(positions: ArrayLike<number>, index: ArrayLike<number> | null, slotOf: (triangle: number) => number = () => 0): Soup {
  const n = Math.floor((index ? index.length : positions.length / 3) / 3);
  const corners = new Float32Array(n * 9);
  const normals = new Float32Array(n * 3);
  const slots = new Uint8Array(n);
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let out = 0;
  for (let t = 0; t < n; t++) {
    const o = out * 9;
    let ok = true;
    for (let k = 0; k < 3; k++) {
      const v = (index ? index[t * 3 + k]! : t * 3 + k) * 3;
      for (let a = 0; a < 3; a++) {
        const x = positions[v + a]!;
        if (!Number.isFinite(x)) ok = false;
        corners[o + k * 3 + a] = x;
      }
    }
    if (!ok) continue;
    const ux = corners[o + 3]! - corners[o]!;
    const uy = corners[o + 4]! - corners[o + 1]!;
    const uz = corners[o + 5]! - corners[o + 2]!;
    const vx = corners[o + 6]! - corners[o]!;
    const vy = corners[o + 7]! - corners[o + 1]!;
    const vz = corners[o + 8]! - corners[o + 2]!;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (len < 1e-12) continue; // a sliver shows nothing
    normals[out * 3] = nx / len;
    normals[out * 3 + 1] = ny / len;
    normals[out * 3 + 2] = nz / len;
    slots[out] = Math.min(255, slotOf(t));
    for (let k = 0; k < 9; k++) {
      const x = corners[o + k]!;
      const a = k % 3;
      if (x < min[a]!) min[a] = x;
      if (x > max[a]!) max[a] = x;
    }
    out++;
  }
  return { count: out, corners: corners.subarray(0, out * 9), normals: normals.subarray(0, out * 3), slots: slots.subarray(0, out), min, max };
}

/** A geometry's triangles, with the material slot its groups give each. */
export function soupOf(g: BufferGeometry): Soup {
  const pos = g.getAttribute('position');
  if (!pos) return soupFrom([], null);
  let positions: ArrayLike<number> = pos.array;
  // Interleaved or packed vertices: read them out one by one.
  if ((pos as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute || pos.normalized || pos.itemSize !== 3) {
    const flat = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) flat.set([pos.getX(i), pos.getY(i), pos.getZ(i)], i * 3);
    positions = flat;
  }
  const groups = g.groups;
  const slotOf = groups.length > 1 ? (t: number) => groups.find((x) => t * 3 >= x.start && t * 3 < x.start + x.count)?.materialIndex ?? 0 : undefined;
  return soupFrom(positions, g.index ? (g.index.array) : null, slotOf);
}

/** Below this a mesh is drawn as it is while the view moves. */
const COARSE_FROM = 80;

/** The same shape with about a tenth of the triangles, for drawing while the view moves. */
export function coarseSoup(s: Soup): Soup {
  if (s.count <= COARSE_FROM) return s;
  const index = new Uint32Array(s.count * 3);
  const ids = new Map<string, number>();
  const points: number[] = [];
  for (let i = 0; i < index.length; i++) {
    const x = s.corners[i * 3]!;
    const y = s.corners[i * 3 + 1]!;
    const z = s.corners[i * 3 + 2]!;
    const key = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    let id = ids.get(key);
    if (id === undefined) {
      id = points.length / 3;
      ids.set(key, id);
      points.push(x, y, z);
    }
    index[i] = id;
  }
  const positions = new Float32Array(points);
  const small = simplifySloppy(index, positions, Math.max(COARSE_FROM, Math.round(s.count * 0.1)) * 3);
  if (!small.length) return s;
  const out = soupFrom(positions, small);
  // Coarse triangles have no slot of their own: the mesh's commonest one.
  const tally = new Map<number, number>();
  for (const slot of s.slots) tally.set(slot, (tally.get(slot) ?? 0) + 1);
  out.slots.fill([...tally].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0);
  return out.count ? out : s;
}

/** One mesh to draw: its triangles and a colour (0–1 each, as shown on screen) and alpha per material slot. */
export interface SoftItem {
  key: string;
  soup: Soup;
  colors: readonly (readonly [number, number, number, number])[];
}

const SHADES = 24;
const BUCKETS = 4096;

/** Triangles on screen, furthest first: six canvas numbers and a fill each. */
export interface Painted {
  count: number;
  xy: Float32Array;
  order: Uint32Array;
  /** Index into `fills`. */
  fill: Uint32Array;
  fills: { style: string; alpha: number }[];
}

export function paint(items: readonly SoftItem[], l: Lens, width: number, height: number): Painted {
  let total = 0;
  for (const it of items) total += it.soup.count;
  const xy = new Float32Array(total * 6);
  const depth = new Float32Array(total);
  const fill = new Uint32Array(total);
  const fills: { style: string; alpha: number }[] = [];
  const [ex, ey, ez] = l.eye;
  const [rx, ry, rz] = l.right;
  const [ux, uy, uz] = l.up;
  const [fx, fy, fz] = l.forward;
  // Light from above the camera's left shoulder, so faces turn darker as they turn away.
  const light = [-fx + ux * 0.7 - rx * 0.35, -fy + uy * 0.7 - ry * 0.35, -fz + uz * 0.7 - rz * 0.35 + 0.25];
  const ll = Math.hypot(light[0]!, light[1]!, light[2]!);
  const lx = light[0]! / ll;
  const ly = light[1]! / ll;
  const lz = light[2]! / ll;
  let n = 0;
  let near = Infinity;
  let far = -Infinity;
  for (const it of items) {
    const { corners, normals, slots, count } = it.soup;
    const bases = it.colors.map(([r, g, b, a]) => {
      const base = fills.length;
      for (let s = 0; s < SHADES; s++) {
        const k = 0.22 + (0.95 * s) / (SHADES - 1);
        const v = (x: number) => Math.max(0, Math.min(255, Math.round(x * k * 255)));
        fills.push({ style: `rgb(${v(r)},${v(g)},${v(b)})`, alpha: a }); // token-lint-ignore: a shaded material colour, not UI
      }
      return base;
    });
    for (let t = 0; t < count; t++) {
      const o = t * 9;
      const q = n * 6;
      let sum = 0;
      let behind = false;
      let x0 = Infinity;
      let x1 = -Infinity;
      let y0 = Infinity;
      let y1 = -Infinity;
      for (let k = 0; k < 3; k++) {
        const dx = corners[o + k * 3]! - ex;
        const dy = corners[o + k * 3 + 1]! - ey;
        const dz = corners[o + k * 3 + 2]! - ez;
        const d = dx * fx + dy * fy + dz * fz;
        if (d < NEAR) {
          behind = true;
          break;
        }
        const x = l.cx + (l.scale * (dx * rx + dy * ry + dz * rz)) / d;
        const y = l.cy - (l.scale * (dx * ux + dy * uy + dz * uz)) / d;
        xy[q + k * 2] = x;
        xy[q + k * 2 + 1] = y;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        sum += d;
      }
      if (behind || x1 < 0 || y1 < 0 || x0 > width || y0 > height) continue;
      const lit = Math.abs(normals[t * 3]! * lx + normals[t * 3 + 1]! * ly + normals[t * 3 + 2]! * lz);
      fill[n] = (bases[slots[t]!] ?? bases[0] ?? 0) + Math.round(lit * (SHADES - 1));
      depth[n] = sum;
      if (sum < near) near = sum;
      if (sum > far) far = sum;
      n++;
    }
  }
  // Furthest first, by counting into slices of depth: far quicker than a sort where scripts run slowly.
  const order = new Uint32Array(n);
  const heads = new Uint32Array(BUCKETS + 1);
  const span = far > near ? (BUCKETS - 1) / (far - near) : 0;
  const slice = (i: number) => BUCKETS - 1 - Math.floor((depth[i]! - near) * span);
  for (let i = 0; i < n; i++) heads[slice(i) + 1]!++;
  for (let b = 0; b < BUCKETS; b++) heads[b + 1]! += heads[b]!;
  for (let i = 0; i < n; i++) order[heads[slice(i)]!++] = i;
  return { count: n, xy, order, fill, fills };
}

/** Draw triangles `from`… until done or `until()` says to stop; returns where it got to. */
export function drawPainted(ctx: CanvasRenderingContext2D, p: Painted, from = 0, until?: () => boolean): number {
  ctx.lineWidth = 0.8;
  ctx.lineJoin = 'round';
  let last = -1;
  let i = from;
  for (; i < p.count; i++) {
    if (until && (i & 127) === 0 && i > from && until()) break;
    const t = p.order[i]!;
    const f = p.fill[t]!;
    if (f !== last) {
      const { style, alpha } = p.fills[f]!;
      ctx.fillStyle = style;
      ctx.strokeStyle = style;
      ctx.globalAlpha = alpha;
      last = f;
    }
    const q = t * 6;
    ctx.beginPath();
    ctx.moveTo(p.xy[q]!, p.xy[q + 1]!);
    ctx.lineTo(p.xy[q + 2]!, p.xy[q + 3]!);
    ctx.lineTo(p.xy[q + 4]!, p.xy[q + 5]!);
    ctx.closePath();
    ctx.fill();
    // A hairline in the same colour closes the seams between neighbours (not on see-through ones, where it would show).
    if (p.fills[f]!.alpha === 1) ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return i;
}

// ---------------------------------------------------------------- picking

/** The nearest mesh a ray hits, and where. */
export function pickMesh(items: readonly { key: string; soup: Soup }[], eye: P3, dir: P3): { key: string; point: [number, number, number]; normal: [number, number, number] } | null {
  let best = Infinity;
  let hit: { key: string; t: number; soup: Soup } | null = null;
  for (const it of items) {
    if (!rayHitsBox(it.soup.min, it.soup.max, eye, dir, best)) continue;
    const c = it.soup.corners;
    for (let t = 0; t < it.soup.count; t++) {
      const o = t * 9;
      const e1x = c[o + 3]! - c[o]!;
      const e1y = c[o + 4]! - c[o + 1]!;
      const e1z = c[o + 5]! - c[o + 2]!;
      const e2x = c[o + 6]! - c[o]!;
      const e2y = c[o + 7]! - c[o + 1]!;
      const e2z = c[o + 8]! - c[o + 2]!;
      const px = dir[1] * e2z - dir[2] * e2y;
      const py = dir[2] * e2x - dir[0] * e2z;
      const pz = dir[0] * e2y - dir[1] * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (det > -1e-12 && det < 1e-12) continue;
      const sx = eye[0] - c[o]!;
      const sy = eye[1] - c[o + 1]!;
      const sz = eye[2] - c[o + 2]!;
      const u = (sx * px + sy * py + sz * pz) / det;
      if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y;
      const qy = sz * e1x - sx * e1z;
      const qz = sx * e1y - sy * e1x;
      const v = (dir[0] * qx + dir[1] * qy + dir[2] * qz) / det;
      if (v < 0 || u + v > 1) continue;
      const d = (e2x * qx + e2y * qy + e2z * qz) / det;
      if (d > NEAR && d < best) {
        best = d;
        hit = { key: it.key, t, soup: it.soup };
      }
    }
  }
  if (!hit) return null;
  const n = hit.soup.normals.subarray(hit.t * 3, hit.t * 3 + 3);
  // The side the ray came from.
  const s = n[0]! * dir[0] + n[1]! * dir[1] + n[2]! * dir[2] > 0 ? -1 : 1;
  return { key: hit.key, point: [eye[0] + dir[0] * best, eye[1] + dir[1] * best, eye[2] + dir[2] * best], normal: [n[0]! * s, n[1]! * s, n[2]! * s] };
}

function rayHitsBox(min: P3, max: P3, eye: P3, dir: P3, limit: number): boolean {
  let a = 0;
  let b = limit;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(dir[k]!) < 1e-12) {
      if (eye[k]! < min[k]! || eye[k]! > max[k]!) return false;
      continue;
    }
    const t0 = (min[k]! - eye[k]!) / dir[k]!;
    const t1 = (max[k]! - eye[k]!) / dir[k]!;
    a = Math.max(a, Math.min(t0, t1));
    b = Math.min(b, Math.max(t0, t1));
    if (a > b) return false;
  }
  return true;
}

/** The node nearest the pointer (within `reach` pixels), the one in front when several share the spot. */
export function pickNode(nodes: readonly { id: string; pos: P3 }[], l: Lens, x: number, y: number, reach = 9): string | null {
  let best: string | null = null;
  let score = Infinity;
  for (const n of nodes) {
    const p = project(l, n.pos);
    if (!p) continue;
    const d = Math.hypot(p[0] - x, p[1] - y);
    if (d > reach) continue;
    const s = d + p[2] * 0.5;
    if (s < score) {
      score = s;
      best = n.id;
    }
  }
  return best;
}

/** The beam nearest the pointer (within `reach` pixels). */
export function pickBeam<T extends { a: P3; b: P3 }>(beams: readonly T[], l: Lens, x: number, y: number, reach = 5): T | null {
  let best: T | null = null;
  let near = reach;
  for (const b of beams) {
    const p = project(l, b.a);
    const q = project(l, b.b);
    if (!p || !q) continue;
    const dx = q[0] - p[0];
    const dy = q[1] - p[1];
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / len)) : 0;
    const d = Math.hypot(p[0] + dx * t - x, p[1] + dy * t - y);
    if (d < near) {
      near = d;
      best = b;
    }
  }
  return best;
}
