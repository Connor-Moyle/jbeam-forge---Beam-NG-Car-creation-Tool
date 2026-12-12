import { beforeAll, describe, expect, it } from 'vitest';
import type { ProxyMesh } from '../../src/shared/proxy/mesh';
import { latticeKind, latticeProxy } from '../../src/shared/proxy/lattice';
import { buildProxy } from '../../src/shared/proxy/build';
import { meshoptReady } from '../../src/shared/proxy/shapes';

/** Closed box shell (x∈[x0,x1], y∈[y0,y1], z∈[z0,z1]), n×n per face. */
function box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, n = 6): ProxyMesh {
  const p: number[] = [];
  const idx: number[] = [];
  const face = (o: number[], u: number[], v: number[]) => {
    const base = p.length / 3;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) p.push(o[0]! + (u[0]! * i + v[0]! * j) / n, o[1]! + (u[1]! * i + v[1]! * j) / n, o[2]! + (u[2]! * i + v[2]! * j) / n);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const a = base + i * (n + 1) + j;
        idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
      }
  };
  const [W, L, H] = [x1 - x0, y1 - y0, z1 - z0];
  face([x0, y0, z0], [0, L, 0], [W, 0, 0]);
  face([x0, y0, z1], [W, 0, 0], [0, L, 0]);
  face([x0, y0, z0], [W, 0, 0], [0, 0, H]);
  face([x0, y1, z0], [0, 0, H], [W, 0, 0]);
  face([x0, y0, z0], [0, 0, H], [0, L, 0]);
  face([x1, y0, z0], [0, L, 0], [0, 0, H]);
  return { positions: new Float32Array(p), index: new Uint32Array(idx) };
}

/** A flat panel in the XY plane at height z (a hood). */
function sheet(w: number, l: number, z: number, n = 10): ProxyMesh {
  const p: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) p.push(-w / 2 + (w * i) / n, -2 + (l * j) / n, z);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const a = i * (n + 1) + j;
      idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
    }
  return { positions: new Float32Array(p), index: new Uint32Array(idx) };
}

/** A bumper: a quarter-round sheet wrapping the front corner, across the car. */
function bumper(w: number, r: number, n = 16): ProxyMesh {
  const p: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= n; i++)
    for (let j = 0; j <= n; j++) {
      const th = (Math.PI / 2) * (j / n);
      p.push(-w / 2 + (w * i) / n, -2 - Math.sin(th) * r, 0.3 + Math.cos(th) * r);
    }
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const a = i * (n + 1) + j;
      idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
    }
  return { positions: new Float32Array(p), index: new Uint32Array(idx) };
}

const nodes = (m: ProxyMesh) => Array.from({ length: m.positions.length / 3 }, (_, i) => [m.positions[i * 3]!, m.positions[i * 3 + 1]!, m.positions[i * 3 + 2]!] as const);

beforeAll(async () => {
  await meshoptReady;
});

describe('BeamNG-style rows (lattice)', () => {
  it('tells a shell, a flat panel and a curved panel apart', () => {
    expect(latticeKind(box(-0.8, 0.8, -2, 2, 0.2, 1.4), true)).toBe('shell');
    expect(latticeKind(sheet(1.4, 1.2, 0.9), true)).toBe('flat');
    expect(latticeKind(bumper(1.6, 0.35), true)).toBe('curved');
  });

  it('a shell is rings along its length: the same nodes per ring, every node on the surface, exact left/right twins', () => {
    const m = latticeProxy(box(-0.8, 0.8, -2, 2, 0.2, 1.4), { targetVertices: 160, symmetry: true });
    const ns = nodes(m);
    expect(ns.length).toBeGreaterThan(110);
    expect(ns.length).toBeLessThan(220);
    const onFace = ns.filter(([x, y, z]) => Math.abs(Math.abs(x) - 0.8) < 0.01 || Math.abs(z - 0.2) < 0.01 || Math.abs(z - 1.4) < 0.01 || Math.abs(Math.abs(y) - 2) < 0.06);
    expect(onFace.length / ns.length).toBeGreaterThan(0.95);
    // Every off-centre node has a mirror twin.
    const key = (x: number, y: number, z: number) => `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    const all = new Set(ns.map(([x, y, z]) => key(x, y, z)));
    for (const [x, y, z] of ns) expect(all.has(key(-x === 0 ? 0 : -x, y, z)), key(x, y, z)).toBe(true);
    // Rings: the nodes sit on a few stations along the length, the same number on each.
    const ys = new Map<string, number>();
    for (const [, y] of ns) ys.set(y.toFixed(3), (ys.get(y.toFixed(3)) ?? 0) + 1);
    const counts = new Set(ys.values());
    expect(counts.size).toBe(1);
    expect(ys.size).toBeGreaterThanOrEqual(6);
    // Cross ties inside each ring.
    expect(m.extraEdges?.length).toBeGreaterThan(ys.size * 4);
  });

  it('a flat panel is a grid of rows and columns on its face, mirrored', () => {
    const m = latticeProxy(sheet(1.4, 1.2, 0.9), { targetVertices: 20, symmetry: true });
    const ns = nodes(m);
    expect(ns.length).toBeGreaterThanOrEqual(15);
    expect(ns.length).toBeLessThanOrEqual(30);
    // Every node on the face, but the rigidifier set back under it (towards the middle of the car),
    // tied to every panel node so the sheet holds its shape.
    const off = ns.filter(([, , z]) => Math.abs(z - 0.9) > 0.01);
    expect(off.length).toBe(1);
    expect(off[0]![2]).toBeLessThan(0.9 - 0.05);
    expect(Math.abs(off[0]![0])).toBeLessThan(0.01);
    const r = ns.indexOf(off[0]!);
    expect(new Set((m.extraEdges ?? []).filter((e) => e.includes(r)).map((e) => e[0] + e[1] - r)).size).toBe(ns.length - 1);
    // One piece: beams join the left half to the right (no fold line down the middle).
    const all = [...(m.extraEdges ?? [])];
    for (let t = 0; t < m.index.length; t += 3) for (let k = 0; k < 3; k++) all.push([m.index[t + k]!, m.index[t + ((k + 1) % 3)]!]);
    const centre = ns.map((_, i) => i).filter((i) => i !== r && Math.abs(ns[i]![0]) < 1e-4);
    expect(centre.length).toBeGreaterThanOrEqual(2);
    for (const c of centre) {
      const sides = all.filter((e) => e.includes(c)).map((e) => ns[e[0] + e[1] - c]![0]);
      expect(sides.some((x) => x > 1e-3) && sides.some((x) => x < -1e-3)).toBe(true);
    }
    // The outline is reached: nodes at both side edges.
    expect(Math.max(...ns.map((n) => n[0]))).toBeGreaterThan(0.6);
    expect(Math.min(...ns.map((n) => n[0]))).toBeLessThan(-0.6);
  });

  it('a curved panel follows its curve: every node on the sheet, near the asked-for count', () => {
    const m = latticeProxy(bumper(1.6, 0.35), { targetVertices: 24, symmetry: true });
    const ns = nodes(m);
    expect(ns.length).toBeGreaterThanOrEqual(18);
    expect(ns.length).toBeLessThanOrEqual(36);
    // Distance from the bumper's axis (y = -2, z = 0.3) is its radius, but for its rigidifiers set back inside.
    const inside = ns.filter(([, y, z]) => Math.hypot(y + 2, z - 0.3) < 0.3);
    expect(inside.length).toBeGreaterThanOrEqual(1);
    expect(inside.length).toBeLessThanOrEqual(4);
    for (const [, y, z] of ns.filter((n) => !inside.includes(n))) expect(Math.hypot(y + 2, z - 0.3)).toBeCloseTo(0.35, 1);
    // It wraps: nodes on the front face and on top.
    expect(ns.some(([, y]) => y < -2.3)).toBe(true);
    expect(ns.some(([, , z]) => z > 0.6)).toBe(true);
  });

  it('runs through buildProxy as a mode', () => {
    const r = buildProxy(box(-0.8, 0.8, -2, 2, 0.2, 1.4), { mode: 'lattice', targetVertices: 120, symmetry: true, maxEdge: 0.75, minEdge: 0.04, inset: 0.005 });
    expect(r.stats.vertices).toBeGreaterThan(60);
    expect(r.stats.triangles).toBeGreaterThan(r.stats.vertices);
  });
});
