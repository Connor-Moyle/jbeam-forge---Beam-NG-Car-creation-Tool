import { rotateAbout } from '../hinges/geometry';

/**
 * Nodes that start out touching another part's collision surface. With self-collision on, the game
 * pushes such a node off that surface the moment the car spawns: a grille tucked against the bumper
 * broke its own mounts (23 beams on the demo car; 4 with these nodes left out of self-collision).
 * Everything else keeps self-collision, so parts still hit each other in a crash.
 */

type V3 = readonly [number, number, number];

const sub = (a: V3, b: V3): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Distance from p to triangle abc (closest point on the triangle, Ericson's method). */
export function pointTriangleDistance(p: V3, a: V3, b: V3, c: V3): number {
  const ab = sub(b, a);
  const ac = sub(c, a);
  const ap = sub(p, a);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  const at = (q: V3) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  const lerp = (u: V3, v: V3, t: number): V3 => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t, u[2] + (v[2] - u[2]) * t];
  if (d1 <= 0 && d2 <= 0) return at(a);
  const bp = sub(p, b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return at(b);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return at(lerp(a, b, d1 / (d1 - d3)));
  const cp = sub(p, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return at(c);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return at(lerp(a, c, d2 / (d2 - d6)));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return at(lerp(b, c, (d4 - d3) / (d4 - d3 + (d5 - d6))));
  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  return at([a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w]);
}

export const CONTACT_GAP = 0.025;

/** Ids of nodes within `gap` of a collision triangle that belongs to a different part. */
export function nodesTouchingOtherParts(
  nodes: readonly { id: string; partId: string; pos: V3 }[],
  tris: readonly { ids: readonly [string, string, string]; partId: string }[],
  gap = CONTACT_GAP,
  /** Parts made to close against others (doors, hood, trunk): their contact is what holds them shut. */
  closing: ReadonlySet<string> = new Set(),
): Set<string> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  tris = tris.filter((t) => !closing.has(t.partId));
  nodes = nodes.filter((n) => !closing.has(n.partId));
  // Triangles in a coarse grid, so each node only looks at the ones nearby.
  const cell = Math.max(0.25, gap * 4);
  const key = (x: number, y: number, z: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  const grid = new Map<string, { a: V3; b: V3; c: V3; partId: string }[]>();
  for (const t of tris) {
    const [a, b, c] = t.ids.map((id) => byId.get(id)?.pos);
    if (!a || !b || !c) continue;
    const lo = [0, 1, 2].map((k) => Math.floor((Math.min(a[k]!, b[k]!, c[k]!) - gap) / cell));
    const hi = [0, 1, 2].map((k) => Math.floor((Math.max(a[k]!, b[k]!, c[k]!) + gap) / cell));
    const entry = { a, b, c, partId: t.partId };
    for (let x = lo[0]!; x <= hi[0]!; x++)
      for (let y = lo[1]!; y <= hi[1]!; y++)
        for (let z = lo[2]!; z <= hi[2]!; z++) {
          const k = `${x},${y},${z}`;
          const list = grid.get(k) ?? [];
          list.push(entry);
          grid.set(k, list);
        }
  }
  const out = new Set<string>();
  for (const n of nodes) {
    const near = grid.get(key(n.pos[0], n.pos[1], n.pos[2]));
    if (near?.some((t) => t.partId !== n.partId && pointTriangleDistance(n.pos, t.a, t.b, t.c) < gap)) out.add(n.id);
  }
  return out;
}

/**
 * The rest of a small part that runs along a side door. A door slams a few degrees past shut before
 * its seals and latch bring it back, and flexes as it does: the practice car's hooked behind two of
 * the side skirt's nodes that were clear of it on paper, and stopped 4 cm ajar. So one node in the
 * way takes the part's others out too; it still hits the ground and other cars. `stays` are parts
 * that keep theirs (the body, and the doors and lids themselves).
 */
export function restOfTrim(nodes: readonly { id: string; partId: string }[], inDoorsWay: ReadonlySet<string>, stays: ReadonlySet<string>): Set<string> {
  const parts = new Map<string, { id: string }[]>();
  for (const n of nodes) if (!stays.has(n.partId)) parts.set(n.partId, [...(parts.get(n.partId) ?? []), n]);
  const rest = new Set<string>();
  for (const list of parts.values()) {
    if (!list.some((n) => inDoorsWay.has(n.id))) continue;
    for (const n of list) if (!inDoorsWay.has(n.id)) rest.add(n.id);
  }
  return rest;
}

const STEP = 5; // degrees between the looks at a part on its way open
const FINE = 1; // and between the looks for something it only brushes past
/** m: nearer than this on the way, it rubs. Side skirt nodes 5 to 20 mm off held the practice car's doors at 8 cm. */
export const SWING_GAP = 0.03;

/** Does the line p→q pass through triangle abc (Möller–Trumbore, both faces)? */
function crosses(p: V3, q: V3, a: V3, b: V3, c: V3): boolean {
  const d = sub(q, p);
  const e1 = sub(b, a);
  const e2 = sub(c, a);
  const h: V3 = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
  const det = dot(e1, h);
  if (Math.abs(det) < 1e-12) return false;
  const s = sub(p, a);
  const u = dot(s, h) / det;
  if (u < 0 || u > 1) return false;
  const g: V3 = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
  const v = dot(d, g) / det;
  if (v < 0 || u + v > 1) return false;
  const t = dot(e2, g) / det;
  return t >= 0 && t <= 1;
}

const around = (points: readonly V3[]) => ({
  lo: [0, 1, 2].map((k) => Math.min(...points.map((p) => p[k]!))),
  hi: [0, 1, 2].map((k) => Math.max(...points.map((p) => p[k]!))),
});
const apart = (a: ReturnType<typeof around>, b: ReturnType<typeof around>) => [0, 1, 2].some((k) => a.hi[k]! < b.lo[k]! || a.lo[k]! > b.hi[k]!);

/**
 * Nodes that have to pass through another part's collision surface, or brush past it, for a hinged part to open: the
 * part's own (it sits inside the body's surface, which covers the door opening), and others' nodes
 * the part's surface would have to pass. In the game they held the practice car's doors at 3 cm.
 */
export function nodesBlockingHinges(
  nodes: readonly { id: string; partId: string; pos: V3 }[],
  tris: readonly { ids: readonly [string, string, string]; partId: string }[],
  hinges: readonly { axis: readonly [V3, V3]; openAngle: number; direction: 1 | -1; moving: ReadonlySet<string> }[],
): Set<string> {
  const out = new Set<string>();
  const at = new Map(nodes.map((n) => [n.id, n.pos]));
  const placed = tris.flatMap((t) => {
    const [a, b, c] = t.ids.map((id) => at.get(id));
    return a && b && c ? [{ partId: t.partId, a, b, c, box: around([a, b, c]) }] : [];
  });
  for (const h of hinges) {
    const steps = Math.max(1, Math.ceil(h.openAngle / STEP));
    const path = (p: V3, way: 1 | -1) => Array.from({ length: steps + 1 }, (_, i) => rotateAbout(p, h.axis[0], h.axis[1], (h.openAngle * h.direction * way * i) / steps) as V3);
    const fine = Math.max(1, Math.ceil(h.openAngle / FINE));
    const meets = (n: { id: string; pos: V3 }, surface: typeof placed, way: 1 | -1) => {
      const p = path(n.pos, way);
      const tight = around(p);
      const box = { lo: tight.lo.map((x) => x - SWING_GAP), hi: tight.hi.map((x) => x + SWING_GAP) };
      const near = surface.filter((t) => !apart(box, t.box));
      if (!near.length) return false;
      for (const t of near) for (let i = 0; i < steps; i++) if (crosses(p[i]!, p[i + 1]!, t.a, t.b, t.c)) return true;
      for (let i = 0; i <= fine; i++) {
        const q = rotateAbout(n.pos, h.axis[0], h.axis[1], (h.openAngle * h.direction * way * i) / fine) as V3;
        for (const t of near) if (pointTriangleDistance(q, t.a, t.b, t.c) < SWING_GAP) return true;
      }
      return false;
    };
    const mine = nodes.filter((n) => h.moving.has(n.partId));
    if (!mine.length) continue;
    const swept = around(mine.flatMap((n) => path(n.pos, 1)));
    const wide = { lo: swept.lo.map((x) => x - SWING_GAP), hi: swept.hi.map((x) => x + SWING_GAP) };
    const others = placed.filter((t) => !h.moving.has(t.partId) && !apart(wide, t.box));
    for (const n of mine) if (!out.has(n.id) && meets(n, others, 1)) out.add(n.id);
    // The others' nodes as the moving part sees them: turning the other way about its hinge.
    const own = placed.filter((t) => h.moving.has(t.partId));
    for (const n of nodes) if (!out.has(n.id) && !h.moving.has(n.partId) && !apart(wide, around([n.pos])) && meets(n, own, -1)) out.add(n.id);
  }
  return out;
}
