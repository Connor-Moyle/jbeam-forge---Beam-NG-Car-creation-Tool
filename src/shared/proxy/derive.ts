import type { StructBeam, StructNode, StructTri } from '../project/schema';
import type { PositionAxis } from '../taxonomy/schema';
import { edges, type ProxyMesh } from './mesh';
import { principalAxes as cloudAxes } from './shapes';
import { ATTACHMENT_VALUES, BEAM_PRESET_VALUES, type AttachmentStyle, type BeamPresetId, type BracingDensity } from './presets';

/**
 * Proxy → jbeam structure (SPEC §4.4): vertices → nodes, edges → beams,
 * faces → collision triangles; plus bending braces, node weights from the
 * part's target mass, and attachment beams to the parent part.
 * Conventions follow docs/proxy-generation.md.
 */

/** Positions with |x| below this are centre nodes (no l/r suffix). */
const CENTRE_EPS = 1e-4;
export const LIGHT_NODE_KG = 0.25;
/** No generated node is lighter than this (see deriveStructure). */
export const FLOOR_NODE_KG = 0.15;

/**
 * Position tag inside node ids: the fore letter for front/rear and corner
 * parts. The side is carried by the l/r suffix, so left/right parts need none.
 */
export function positionTag(axis: PositionAxis, position: string | null): string {
  if (!position || axis === 'none' || axis === 'lr') return '';
  return position[0] === 'F' ? 'f' : 'r';
}

/**
 * Node ids `<prefix><n><l|r>`: numbered front→rear, top→bottom; a vertex and
 * its exact mirror share `n`. Ids already `taken` (other parts) are skipped.
 */
export function nameNodes(positions: ArrayLike<number>, prefix: string, taken: ReadonlySet<string> = new Set()): string[] {
  const n = positions.length / 3;
  const ids = new Array<string>(n);
  const key = (x: number, y: number, z: number) => `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
  const byPos = new Map<string, number>();
  for (let v = 0; v < n; v++) byPos.set(key(positions[v * 3]!, positions[v * 3 + 1]!, positions[v * 3 + 2]!), v);
  // Slots: centre vertices, left vertices (with their mirror twin if any), unmatched right vertices.
  const slots: { verts: [number | null, number | null, number | null]; y: number; z: number }[] = []; // [centre, left, right]
  const used = new Uint8Array(n);
  for (let v = 0; v < n; v++) {
    if (used[v]) continue;
    const x = positions[v * 3]!;
    const y = positions[v * 3 + 1]!;
    const z = positions[v * 3 + 2]!;
    used[v] = 1;
    if (Math.abs(x) < CENTRE_EPS) slots.push({ verts: [v, null, null], y, z });
    else {
      const twin = byPos.get(key(-x, y, z));
      const pair = twin !== undefined && !used[twin] ? twin : null;
      if (pair !== null) used[pair] = 1;
      slots.push({ verts: x > 0 ? [null, v, pair] : [null, pair, v], y, z });
    }
  }
  slots.sort((a, b) => a.y - b.y || b.z - a.z);
  let num = 1;
  for (const slot of slots) {
    const [c, l, r] = slot.verts;
    const ok = (k: number) => (c === null || !taken.has(`${prefix}${k}`)) && (l === null || !taken.has(`${prefix}${k}l`)) && (r === null || !taken.has(`${prefix}${k}r`));
    while (!ok(num)) num++;
    if (c !== null) ids[c] = `${prefix}${num}`;
    if (l !== null) ids[l] = `${prefix}${num}l`;
    if (r !== null) ids[r] = `${prefix}${num}r`;
    num++;
  }
  return ids;
}

/**
 * Bending braces: for every edge shared by two triangles, a beam between the
 * two opposite vertices (stops thin shells folding like paper).
 * light = every third edge, standard = all, heavy = all + links to the nearest
 * non-connected nodes within 2.5 × the median edge length (volumetric).
 */
export function braces(mesh: ProxyMesh, density: BracingDensity): [number, number][] {
  if (density === 'none') return [];
  const opposite = new Map<string, number[]>();
  const k = (a: number, b: number) => (a < b ? `${a}_${b}` : `${b}_${a}`);
  for (let t = 0; t < mesh.index.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = mesh.index[t + e]!;
      const b = mesh.index[t + ((e + 1) % 3)]!;
      const c = mesh.index[t + ((e + 2) % 3)]!;
      const list = opposite.get(k(a, b));
      if (list) list.push(c);
      else opposite.set(k(a, b), [c]);
    }
  }
  const connected = new Set(edges(mesh).map(([a, b]) => k(a, b)));
  const out = new Map<string, [number, number]>();
  let i = 0;
  for (const list of opposite.values()) {
    if (list.length !== 2) continue;
    i++;
    if (density === 'light' && i % 3 !== 0) continue;
    const [c, d] = list as [number, number];
    if (c === d || connected.has(k(c, d))) continue;
    out.set(k(c, d), [Math.min(c, d), Math.max(c, d)]);
  }
  if (density === 'heavy') {
    const p = mesh.positions;
    const n = p.length / 3;
    const dist = (a: number, b: number) => Math.hypot(p[a * 3]! - p[b * 3]!, p[a * 3 + 1]! - p[b * 3 + 1]!, p[a * 3 + 2]! - p[b * 3 + 2]!);
    const lengths = edges(mesh)
      .map(([a, b]) => dist(a, b))
      .sort((x, y) => x - y);
    const reach = 2.5 * (lengths[Math.floor(lengths.length / 2)] ?? 0.3);
    for (let a = 0; a < n; a++) {
      const near: [number, number][] = [];
      for (let b = 0; b < n; b++) {
        if (a === b || connected.has(k(a, b)) || out.has(k(a, b))) continue;
        const d = dist(a, b);
        if (d <= reach) near.push([b, d]);
      }
      near.sort((x, y) => x[1] - y[1]);
      for (const [b] of near.slice(0, 2)) out.set(k(a, b), [Math.min(a, b), Math.max(a, b)]);
    }
    // Cage bracing across a symmetric body, like official bodies: every off-centre node ties to its
    // exact mirror twin (a width beam) and crosses to its neighbours' twins (X-diagonals).
    const key3 = (x: number, y: number, z: number) => `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    const at = new Map<string, number>();
    for (let v = 0; v < n; v++) at.set(key3(p[v * 3]!, p[v * 3 + 1]!, p[v * 3 + 2]!), v);
    const twin = (v: number) => (Math.abs(p[v * 3]!) < 1e-3 ? undefined : at.get(key3(-p[v * 3]!, p[v * 3 + 1]!, p[v * 3 + 2]!)));
    const neighbours = new Map<number, number[]>();
    for (const [a, b] of edges(mesh)) {
      neighbours.set(a, [...(neighbours.get(a) ?? []), b]);
      neighbours.set(b, [...(neighbours.get(b) ?? []), a]);
    }
    const add = (a: number, b: number | undefined) => {
      if (b === undefined || a === b || connected.has(k(a, b))) return;
      out.set(k(a, b), [Math.min(a, b), Math.max(a, b)]);
    };
    // Only where a real body has cross members: the floor, the roof and the two ends (bulkhead,
    // rear panel). Tying every side node across would fill the cabin and engine bay with beams.
    let zLo = Infinity;
    let zHi = -Infinity;
    let yLo = Infinity;
    let yHi = -Infinity;
    for (let v = 0; v < n; v++) {
      zLo = Math.min(zLo, p[v * 3 + 2]!);
      zHi = Math.max(zHi, p[v * 3 + 2]!);
      yLo = Math.min(yLo, p[v * 3 + 1]!);
      yHi = Math.max(yHi, p[v * 3 + 1]!);
    }
    const crossMember = (v: number) => {
      const z = p[v * 3 + 2]!;
      const y = p[v * 3 + 1]!;
      return z < zLo + 0.22 * (zHi - zLo) || z > zHi - 0.12 * (zHi - zLo) || y < yLo + 0.08 * (yHi - yLo) || y > yHi - 0.08 * (yHi - yLo);
    };
    for (let a = 0; a < n; a++) {
      if (p[a * 3]! <= 0) continue; // left side drives it; the right side is its mirror
      if (!crossMember(a)) continue;
      const t = twin(a);
      if (t === undefined) continue;
      add(a, t);
      for (const nb of neighbours.get(a) ?? []) if (p[nb * 3]! > 0 && crossMember(nb)) add(a, twin(nb));
    }
  }
  return [...out.values()];
}

/** A node whose beams give it less hold than this along some direction (the sum of the squared parts of its beams' directions that way) gets braced there. */
const WEAK_HOLD = 0.3;

/**
 * Braces for nodes that are not held in every direction. A node on a flat or long face has all its
 * beams in one plane (or nearly along one line): nothing stops it moving across them, and it flaps.
 * A side skirt's mid nodes hung on five beams in a plane and stood 70 mm out of place at rest in the
 * game. Each such node gets up to two beams to the nodes that lie most nearly along the direction
 * it lacks, one each way where there are any.
 */
export function holdEveryWay(nodes: readonly StructNode[], beams: readonly StructBeam[], partId: string): StructBeam[] {
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const linked = nodes.map(() => new Set<number>());
  for (const b of beams) {
    const i = index.get(b.id1);
    const j = index.get(b.id2);
    if (i === undefined || j === undefined) continue;
    linked[i]!.add(j);
    linked[j]!.add(i);
  }
  const lengths = beams
    .map((b) => {
      const p = nodes[index.get(b.id1) ?? -1]?.pos;
      const q = nodes[index.get(b.id2) ?? -1]?.pos;
      return p && q ? Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) : 0;
    })
    .filter((l) => l > 0)
    .sort((x, y) => x - y);
  const reach = 3 * (lengths[Math.floor(lengths.length / 2)] ?? 0.4);
  const out: StructBeam[] = [];
  const made = new Set<string>();
  nodes.forEach((n, i) => {
    if (linked[i]!.size < 2) return;
    // The directions of its beams, each way, as a cloud about the node: its thinnest axis is the way it isn't held.
    const cloud: number[] = [];
    for (const j of linked[i]!) {
      const q = nodes[j]!.pos;
      const d = [q[0] - n.pos[0], q[1] - n.pos[1], q[2] - n.pos[2]];
      const l = Math.hypot(d[0]!, d[1]!, d[2]!) || 1;
      cloud.push(d[0]! / l, d[1]! / l, d[2]! / l, -d[0]! / l, -d[1]! / l, -d[2]! / l);
    }
    const weak = cloudAxes(cloud).axes[2]!;
    let hold = 0;
    for (let k = 0; k < cloud.length; k += 6) hold += (cloud[k]! * weak[0] + cloud[k + 1]! * weak[1] + cloud[k + 2]! * weak[2]) ** 2;
    if (hold >= WEAK_HOLD) return;
    const candidates = nodes
      .map((m, j) => {
        if (j === i || linked[i]!.has(j)) return null;
        const d = [m.pos[0] - n.pos[0], m.pos[1] - n.pos[1], m.pos[2] - n.pos[2]];
        const l = Math.hypot(d[0]!, d[1]!, d[2]!);
        if (l < 0.03 || l > reach) return null;
        const along = (d[0]! * weak[0] + d[1]! * weak[1] + d[2]! * weak[2]) / l;
        return Math.abs(along) < 0.45 ? null : { j, along, score: Math.abs(along) / Math.sqrt(l) };
      })
      .filter((c): c is { j: number; along: number; score: number } => c !== null)
      .sort((x, y) => y.score - x.score);
    const picks = [candidates.find((c) => c.along > 0), candidates.find((c) => c.along < 0)].filter((c): c is { j: number; along: number; score: number } => !!c);
    if (picks.length < 2 && candidates[1] && !picks.includes(candidates[1])) picks.push(candidates[1]);
    for (const c of picks.slice(0, 2)) {
      const key = i < c.j ? `${i}_${c.j}` : `${c.j}_${i}`;
      if (made.has(key)) continue;
      made.add(key);
      linked[i]!.add(c.j);
      linked[c.j]!.add(i);
      out.push({ id1: n.id, id2: nodes[c.j]!.id, partId, kind: 'brace' });
    }
  });
  return out;
}

export interface DeriveInput {
  partId: string;
  mesh: ProxyMesh;
  prefix: string;
  massKg: number;
  bracing: BracingDensity;
  /** Node ids used by other parts (vehicle-wide uniqueness). */
  taken?: ReadonlySet<string>;
  /**
   * Give a thin panel stiffener nodes on its inner side (towards this point, the middle of the car).
   * Left out, the part is built from its skin alone.
   */
  stiffenTowards?: readonly [number, number, number];
}

/** How many skin nodes each stiffener is tied to (the game's reach most of a panel: 8 to 12). */
const STIFFENER_LINKS = 10;
/** A panel shallower than this share of its width, and than PANEL_DEPTH, is a thin one. */
const PANEL_FLATNESS = 0.3;
const PANEL_DEPTH = 0.2;
/** Smaller than this across and it's trim, not a panel that needs holding flat. */
const PANEL_MIN_WIDTH = 0.3;

/**
 * Where a thin panel's stiffener nodes go. The game's bonnets, boot lids and doors are a grid of
 * nodes on the skin with one or two more some 15–20 cm inside, tied to the skin all round: that
 * depth is what stops the panel bending (a Pessima bonnet is 0.24 m deep, node to node). A panel
 * built from its skin alone was 0.08 m deep and sagged into the engine bay under its own weight.
 * Returns none for a part with depth of its own.
 */
export function stiffenerPositions(positions: ArrayLike<number>, towards: readonly [number, number, number]): [number, number, number][] {
  const n = positions.length / 3;
  if (n < 6) return [];
  const { center, axes } = cloudAxes(positions);
  const span = axes.map((a) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let v = 0; v < n; v++) {
      const d = (positions[v * 3]! - center[0]) * a[0] + (positions[v * 3 + 1]! - center[1]) * a[1] + (positions[v * 3 + 2]! - center[2]) * a[2];
      lo = Math.min(lo, d);
      hi = Math.max(hi, d);
    }
    return { lo, hi, size: hi - lo };
  });
  const [along, across, depth] = span as [(typeof span)[0], (typeof span)[0], (typeof span)[0]];
  if (across.size < PANEL_MIN_WIDTH || depth.size > PANEL_DEPTH || depth.size > PANEL_FLATNESS * across.size) return [];
  // Inwards: the side of the panel the middle of the car is on.
  const normal = axes[2]!;
  const side = (towards[0] - center[0]) * normal[0] + (towards[1] - center[1]) * normal[1] + (towards[2] - center[2]) * normal[2] >= 0 ? 1 : -1;
  const reach = Math.min(0.2, Math.max(0.1, 0.16 * across.size));
  // One under the middle; a long panel gets two, a quarter of its length either side of it.
  const mid = (along.lo + along.hi) / 2;
  const stations = along.size > 0.9 ? [mid - along.size * 0.22, mid + along.size * 0.22] : [mid];
  const midAcross = (across.lo + across.hi) / 2;
  const inward = side * ((side > 0 ? depth.hi : -depth.lo) + reach);
  // A panel across the car's centre line has its stiffeners on it, or in a pair either side.
  const out = stations.map((s) => [0, 1, 2].map((k) => center[k]! + axes[0]![k]! * s + axes[1]![k]! * midAcross + normal[k]! * inward) as [number, number, number]).map(([x, y, z]): [number, number, number] => [Math.abs(x) < 0.03 ? 0 : x, y, z]);
  // Two either side of the centre line are made an exact pair, as the skin's nodes are.
  const [a, b] = out;
  if (a && b && Math.abs(a[0] + b[0]) < 0.03 && Math.abs(a[1] - b[1]) < 0.03 && Math.abs(a[2] - b[2]) < 0.03) {
    const x = (Math.abs(a[0]) + Math.abs(b[0])) / 2;
    const y = (a[1] + b[1]) / 2;
    const z = (a[2] + b[2]) / 2;
    return [
      [Math.sign(a[0]) * x, y, z],
      [Math.sign(b[0]) * x, y, z],
    ];
  }
  return out;
}

export interface DerivedStructure {
  nodes: StructNode[];
  beams: StructBeam[];
  tris: StructTri[];
  warnings: string[];
}

export function deriveStructure(input: DeriveInput): DerivedStructure {
  const { mesh, partId } = input;
  const ids = nameNodes(mesh.positions, input.prefix, input.taken);
  const n = ids.length;
  const stiffeners = input.stiffenTowards ? stiffenerPositions(mesh.positions, input.stiffenTowards) : [];
  // A node lighter than this with the beams a part gets can't be stepped at 2000 Hz whatever the beams
  // are softened to (a 0.3 kg reverse light's 0.04 kg nodes blew up): the part then weighs a little more than its spec.
  const weight = n ? Math.max(FLOOR_NODE_KG, input.massKg / (n + stiffeners.length)) : 0;
  const warnings: string[] = [];
  if (n && weight < LIGHT_NODE_KG) warnings.push(`Nodes weigh ${weight.toFixed(2)} kg each (below ${LIGHT_NODE_KG} kg): raise the part's mass or lower its detail.`);
  const round = (v: number) => Math.round(v * 1e4) / 1e4 || 0; // no -0
  const nodes: StructNode[] = ids.map((id, v) => ({ id, partId, pos: [round(mesh.positions[v * 3]!), round(mesh.positions[v * 3 + 1]!), round(mesh.positions[v * 3 + 2]!)], weight: Math.round(weight * 1000) / 1000 || 0.001 }));
  const beams: StructBeam[] = [...edges(mesh).map(([a, b]) => ({ id1: ids[a]!, id2: ids[b]!, partId, kind: 'edge' as const })), ...braces(mesh, input.bracing).map(([a, b]) => ({ id1: ids[a]!, id2: ids[b]!, partId, kind: 'brace' as const }))];
  const tris: StructTri[] = [];
  for (let t = 0; t < mesh.index.length; t += 3) tris.push({ ids: [ids[mesh.index[t]!]!, ids[mesh.index[t + 1]!]!, ids[mesh.index[t + 2]!]!], partId });
  // Stiffeners: inside the panel, out of the way of collisions (as the game's are), each tied to the
  // skin nodes round it and to the next stiffener.
  const used = new Set([...ids, ...(input.taken ?? [])]);
  const added: StructNode[] = [];
  for (const at of stiffeners) {
    // On the centre line it has no side; off it, it takes its side's letter like any other node.
    const tail = Math.abs(at[0]) < 1e-3 ? '' : at[0] > 0 ? 'l' : 'r';
    let k = 1;
    // A pair either side of the centre line shares its number (hs1l, hs1r), like every other pair.
    while (used.has(`${input.prefix}s${k}${tail}`)) k++;
    const id = `${input.prefix}s${k}${tail}`;
    used.add(id);
    const node: StructNode = { id, partId, pos: [round(at[0]), round(at[1]), round(at[2])], weight: Math.round(weight * 1000) / 1000 || 0.001, options: { collision: false, selfCollision: false } };
    const near = nodes.map((m) => ({ id: m.id, d: Math.hypot(m.pos[0] - at[0], m.pos[1] - at[1], m.pos[2] - at[2]) })).sort((a, b) => a.d - b.d);
    for (const m of near.slice(0, STIFFENER_LINKS)) beams.push({ id1: id, id2: m.id, partId, kind: 'brace' });
    for (const other of added) beams.push({ id1: other.id, id2: id, partId, kind: 'brace' });
    added.push(node);
  }
  nodes.push(...added);
  // (Not for a part set to no bracing: that is the modder's choice.)
  if (input.bracing !== 'none') beams.push(...holdEveryWay(nodes, beams, partId));
  // A part modelled as separate shells (a frame of rails and cross-members, a cage of tubes) has edges within
  // each shell and none between: in the game the pieces would fall apart. Bridged, whatever the bracing.
  beams.push(...bridgeIslands(nodes, beams, partId));
  return { nodes, beams, tris, warnings };
}

/** Beams joining each island to the island nearest it, by this many closest node pairs. */
const BRIDGE_LINKS = 3;

/**
 * Beams that join a part's disconnected islands (no path of beams between them) into one piece: each
 * island beyond the largest ties to its nearest other island by its closest node pairs.
 */
export function bridgeIslands(nodes: readonly StructNode[], beams: readonly StructBeam[], partId: string): StructBeam[] {
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const parent = nodes.map((_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]!]!;
      x = parent[x]!;
    }
    return x;
  };
  const join = (a: number, b: number) => void (parent[find(a)] = find(b));
  const d = (a: StructNode, b: StructNode) => Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2]);
  for (const b of beams) {
    const a = index.get(b.id1);
    const c = index.get(b.id2);
    if (a !== undefined && c !== undefined) join(a, c);
  }
  // Nodes on the same point (an unwelded seam) count as one: a beam between them would have no length.
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) if (find(i) !== find(j) && d(nodes[i]!, nodes[j]!) < MIN_ATTACH_LENGTH) join(i, j);
  const out: StructBeam[] = [];
  const seen = new Set(beams.map((b) => `${b.id1}|${b.id2}`));
  for (let guard = 0; guard < nodes.length; guard++) {
    const islands = new Map<number, number[]>();
    nodes.forEach((_, i) => islands.set(find(i), [...(islands.get(find(i)) ?? []), i]));
    if (islands.size < 2) break;
    const [small, ...rest] = [...islands.values()].sort((a, b) => a.length - b.length);
    // The closest node pairs between the smallest island and any other.
    const pairs: { a: number; b: number; L: number }[] = [];
    for (const a of small!) for (const other of rest) for (const b of other) pairs.push({ a, b, L: d(nodes[a]!, nodes[b]!) });
    pairs.sort((x, y) => x.L - y.L);
    const usedA = new Set<number>();
    let added = 0;
    for (const p of pairs) {
      if (added >= BRIDGE_LINKS) break;
      if (p.L < MIN_ATTACH_LENGTH || (usedA.has(p.a) && added > 0)) continue;
      const key = `${nodes[p.a]!.id}|${nodes[p.b]!.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      usedA.add(p.a);
      out.push({ id1: nodes[p.a]!.id, id2: nodes[p.b]!.id, partId, kind: 'brace' });
      join(p.a, p.b);
      added++;
    }
    if (!added) break; // nothing joinable (nodes on top of each other): leave it
  }
  return out;
}

/** Beyond this gap (m) a part is "far from its parent": attachment is minimal and a warning is raised. */
export const FAR_FROM_PARENT = 0.3;

/** Smallest distance between any child node and any parent node. */
export function parentGap(child: readonly StructNode[], parent: readonly StructNode[]): number {
  let best = Infinity;
  for (const c of child) for (const p of parent) best = Math.min(best, Math.hypot(c.pos[0] - p.pos[0], c.pos[1] - p.pos[1], c.pos[2] - p.pos[2]));
  return best;
}

/** Shortest attachment beam (m). */
export const MIN_ATTACH_LENGTH = 0.02;

/** How far (m) any node of a part may be from where it's attached, unless the part says otherwise. */
export const ATTACH_SPAN = 0.35;
/** Longest beam the coverage pass adds to reach the parent (m). */
const MAX_COVER_LENGTH = 0.6;
/** Share of the part's length (along each main direction) its attachments must span. */
const SPREAD = 0.7;
/** At least this many parent nodes take a part's attachments (when that many are in reach), this far apart (m). */
const MIN_ANCHORS = 4;
const MIN_ANCHOR_SPACING = 0.05;
/** A shear brace from a held node: at least this long (m) and this far (rad) off every tie it already has. */
const BRACE_MIN_LENGTH = 0.2;
const BRACE_ANGLE = Math.PI / 6;

/** Thinner than this (m) across its least direction, a part is flat. */
const FLAT = 0.04;

export function isFlat(nodes: readonly StructNode[]): boolean {
  if (nodes.length < 4) return false;
  const least = principalAxes(nodes)[2]!;
  const proj = nodes.map((c) => c.pos[0] * least[0] + c.pos[1] * least[1] + c.pos[2] * least[2]);
  return Math.max(...proj) - Math.min(...proj) < FLAT;
}

/** The main directions of a set of nodes, longest first (power iteration on the covariance). */
export function principalAxes(nodes: readonly StructNode[]): [number, number, number][] {
  const n = nodes.length;
  const c = [0, 0, 0];
  for (const x of nodes) for (let k = 0; k < 3; k++) c[k]! += x.pos[k]! / n;
  const m = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const x of nodes) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i * 3 + j]! += (x.pos[i]! - c[i]!) * (x.pos[j]! - c[j]!);
  const axes: [number, number, number][] = [];
  for (let a = 0; a < 3; a++) {
    let v: [number, number, number] = a === 0 ? [1, 0.3, 0.2] : a === 1 ? [0.2, 1, 0.3] : [0.3, 0.2, 1];
    for (let it = 0; it < 40; it++) {
      // Keep it away from the axes already found.
      for (const u of axes) {
        const dot = v[0] * u[0] + v[1] * u[1] + v[2] * u[2];
        v = [v[0] - dot * u[0], v[1] - dot * u[1], v[2] - dot * u[2]];
      }
      const w: [number, number, number] = [m[0]! * v[0] + m[1]! * v[1] + m[2]! * v[2], m[3]! * v[0] + m[4]! * v[1] + m[5]! * v[2], m[6]! * v[0] + m[7]! * v[1] + m[8]! * v[2]];
      for (const u of axes) {
        const dot = w[0] * u[0] + w[1] * u[1] + w[2] * u[2];
        w[0] -= dot * u[0];
        w[1] -= dot * u[1];
        w[2] -= dot * u[2];
      }
      const len = Math.hypot(...w);
      if (len < 1e-12) break;
      v = [w[0] / len, w[1] / len, w[2] / len];
    }
    const len = Math.hypot(...v) || 1;
    axes.push([v[0] / len, v[1] / len, v[2] / len]);
  }
  return axes;
}

export interface AttachOptions {
  /** Every node within this of an attached node (m): small for glass, held all round its frame. */
  span?: number;
  maxBeams?: number;
  /**
   * Nodes of rigid relatives (a sibling roof or cage, the grandparent) a far node may hold on to when
   * the parent alone leaves the part pivoting about a line: a windscreen on a tub holds its top on the roof.
   */
  relatives?: readonly StructNode[];
}

/**
 * Attachment beams from a child part to its parent's nodes (SPEC §4.4):
 * child nodes near the parent get `links` beams each to their nearest parent
 * nodes; then, so the part is held all round and can't pivot about one edge,
 * the node furthest from any attachment is attached too, until every node is
 * within `span` of one. Openable parts get none (their hinges attach them, Phase 9).
 */
export function attachToParent(child: readonly StructNode[], parent: readonly StructNode[], style: AttachmentStyle, partId: string, options: AttachOptions = {}): StructBeam[] {
  if (!child.length || !parent.length) return [];
  const { links } = ATTACHMENT_VALUES[style];
  // A flat part (its nodes in one plane) has no stiffness out of that plane: every node it can, it holds on by.
  const span = isFlat(child) ? 0 : (options.span ?? ATTACH_SPAN);
  const maxBeams = options.maxBeams ?? 150;
  const d = (a: StructNode, b: StructNode) => Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2]);
  const parentDist = child.map((c) => Math.min(...parent.map((p) => d(c, p))));
  const relatives = options.relatives ?? [];
  const relDist = child.map((c) => (relatives.length ? Math.min(...relatives.map((r) => d(c, r))) : Infinity));
  // What each node can hold on to: the parent where it reaches, else a rigid relative (a roof over a windscreen's top).
  const nearestDist = child.map((_, i) => Math.min(parentDist[i]!, relDist[i]!));
  const sorted = [...nearestDist].sort((x, y) => x - y);
  // Nodes within reach of the parent (≤ 0.22 m, as the game attaches most of a panel's nodes; or 1.5× the closest gap when the part sits slightly off),
  // at least 3. A part far from its parent (> FAR_FROM_PARENT) only hangs on its 3 nearest nodes.
  const gap = sorted[0] ?? 0;
  const far = gap > FAR_FROM_PARENT;
  const reach = far ? -1 : Math.max(0.22, gap * 1.5);
  const coverLimit = Math.max(MAX_COVER_LENGTH, gap * 1.5);
  /** The nodes a child node ties to: its parent's when in reach, else the relatives'. */
  const poolOf = (i: number) => (parentDist[i]! <= coverLimit || !relatives.length ? parent : relatives);
  const chosen = new Set<number>();
  child.forEach((_, i) => {
    if (nearestDist[i]! <= reach) chosen.add(i);
  });
  if (chosen.size < 3) for (const i of child.map((_, i) => i).sort((a, b) => nearestDist[a]! - nearestDist[b]!).slice(0, 3)) chosen.add(i);
  // Cover the whole part: the node furthest from every attached one is attached next, while the parent is in reach.
  if (!far) {
    const fromChosen = child.map((c) => Math.min(...[...chosen].map((j) => d(c, child[j]!))));
    for (let guard = 0; guard < child.length; guard++) {
      let pick = -1;
      for (let i = 0; i < child.length; i++) if (!chosen.has(i) && fromChosen[i]! >= span && nearestDist[i]! <= coverLimit && (pick < 0 || fromChosen[i]! > fromChosen[pick]!)) pick = i;
      if (pick < 0) break;
      chosen.add(pick);
      for (let i = 0; i < child.length; i++) fromChosen[i] = Math.min(fromChosen[i]!, d(child[i]!, child[pick]!));
    }
  }
  // Spread: along each of the part's directions, the attachments must span most of the part, or it
  // pivots about the line they make (a grille held only along its bottom row tips forward; a cage held
  // at its feet leans, so its height counts too).
  if (!far && child.length > 3) {
    for (const axis of principalAxes(child)) {
      const proj = child.map((c) => c.pos[0] * axis[0] + c.pos[1] * axis[1] + c.pos[2] * axis[2]);
      const lo = Math.min(...proj);
      const hi = Math.max(...proj);
      if (hi - lo < 0.08) continue;
      for (let guard = 0; guard < child.length; guard++) {
        const held = [...chosen].map((i) => proj[i]!);
        const hlo = Math.min(...held);
        const hhi = Math.max(...held);
        if (hhi - hlo >= SPREAD * (hi - lo)) break;
        // The node furthest outside the attached range, at the side with the most left uncovered.
        const below = hlo - lo;
        const above = hi - hhi;
        const outside = (i: number) => (below >= above ? hlo - proj[i]! : proj[i]! - hhi);
        let pick = -1;
        for (let i = 0; i < child.length; i++) {
          if (chosen.has(i) || nearestDist[i]! > coverLimit) continue;
          if (outside(i) > 0 && (pick < 0 || outside(i) > outside(pick))) pick = i;
        }
        if (pick < 0) break;
        chosen.add(pick);
      }
    }
  }
  const out: StructBeam[] = [];
  const seen = new Set<string>();
  // Nearest first, so a beam budget keeps the closest (strongest) ties.
  for (const i of [...chosen].sort((a, b) => nearestDist[a]! - nearestDist[b]!)) {
    const c = child[i]!;
    // A beam of a few millimetres has no clear direction and shakes in the game: nodes that close are skipped.
    const nearest = [...poolOf(i)].filter((x) => d(c, x) >= MIN_ATTACH_LENGTH).sort((x, y) => d(c, x) - d(c, y)).slice(0, links);
    for (const p of nearest) {
      const key = `${c.id}|${p.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ id1: c.id, id2: p.id, partId, kind: 'attach' });
      if (out.length >= maxBeams) return out;
    }
  }
  // Shear: a node's nearest ties all run much the same way (along the sill under a cage's foot), and a tall
  // part leans on them without stretching one. One brace per held node, to a node well off that line.
  if (!far) {
    const unit = (c: StructNode, p: StructNode) => {
      const L = d(c, p) || 1;
      return [(p.pos[0] - c.pos[0]) / L, (p.pos[1] - c.pos[1]) / L, (p.pos[2] - c.pos[2]) / L];
    };
    for (const i of chosen) {
      const c = child[i]!;
      const pool = poolOf(i);
      const ties = out.filter((b) => b.id1 === c.id).map((b) => pool.find((p) => p.id === b.id2)).filter((p): p is StructNode => !!p);
      if (!ties.length || out.length >= maxBeams) continue;
      const dirs = ties.map((p) => unit(c, p));
      let best: StructNode | null = null;
      let bestAngle = 0;
      for (const p of pool) {
        const L = d(c, p);
        if (L < BRACE_MIN_LENGTH || L > coverLimit || seen.has(`${c.id}|${p.id}`)) continue;
        const u = unit(c, p);
        const angle = Math.acos(Math.min(1, Math.max(...dirs.map((v) => Math.abs(u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!)))));
        if (angle > bestAngle) [best, bestAngle] = [p, angle];
      }
      if (best && bestAngle >= BRACE_ANGLE) {
        seen.add(`${c.id}|${best.id}`);
        out.push({ id1: c.id, id2: best.id, partId, kind: 'attach' });
      }
    }
  }
  // The parent's side spread too: when every beam lands on the same one or two parent nodes the part
  // pivots there like a ball joint (a mirror on a door). More anchors, as far apart as reach allows.
  if (!far) {
    const held = [...chosen].map((i) => child[i]!);
    const anchors = new Set(out.map((b) => b.id2));
    const anchorNodes = () => parent.filter((p) => anchors.has(p.id));
    const reachable = parent.filter((p) => !anchors.has(p.id) && held.some((c) => d(c, p) <= coverLimit && d(c, p) >= MIN_ATTACH_LENGTH));
    while (anchors.size < MIN_ANCHORS && reachable.length && out.length < maxBeams) {
      // The reachable parent node furthest from the anchors so far.
      const used = anchorNodes();
      let best = -1;
      let bestD = -1;
      reachable.forEach((p, k) => {
        const m = used.length ? Math.min(...used.map((u) => d(u, p))) : Infinity;
        if (m > bestD) [best, bestD] = [k, m];
      });
      if (best < 0 || bestD < MIN_ANCHOR_SPACING) break;
      const p = reachable.splice(best, 1)[0]!;
      anchors.add(p.id);
      // Tied to the held nodes nearest it.
      for (const c of [...held].sort((a, b) => d(a, p) - d(b, p)).slice(0, links)) {
        if (d(c, p) > coverLimit || seen.has(`${c.id}|${p.id}`)) continue;
        seen.add(`${c.id}|${p.id}`);
        out.push({ id1: c.id, id2: p.id, partId, kind: 'attach' });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- stability predictor

export const STABILITY_DT = 1 / 2000;
/**
 * ω·Δt limits calibrated on official content (docs/proxy-generation.md). Checked on every official
 * vehicle (scripts/dev/calibrate-stability.mts, game 0.39): cars, trucks and trailers alike keep
 * 99.9% of their nodes at or below 2.4 and almost none above 2.5, so one limit fits every type.
 */
export const STABILITY_OK = 2.5;
export const STABILITY_UNSTABLE = 4;

export type StabilityVerdict = 'ok' | 'marginal' | 'unstable';

export interface StabilityOffender {
  nodeId: string;
  ratio: number;
  weight: number;
  springSum: number;
  message: string;
}

export interface StabilityReport {
  verdict: StabilityVerdict;
  worst: number;
  offenders: StabilityOffender[];
}

export interface SpringLookup {
  /** Spring (N/m) of a beam, from its part's preset / attachment style. */
  spring(beam: StructBeam): number;
}

const si = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(Math.round(n)));

/** Per node ω·Δt with ω = √(Σ incident spring / weight). Worst first. */
export function predictStability(nodes: readonly StructNode[], beams: readonly StructBeam[], springs: SpringLookup): StabilityReport {
  const sum = new Map<string, number>();
  for (const b of beams) {
    const k = springs.spring(b);
    sum.set(b.id1, (sum.get(b.id1) ?? 0) + k);
    sum.set(b.id2, (sum.get(b.id2) ?? 0) + k);
  }
  const offenders: StabilityOffender[] = [];
  let worst = 0;
  for (const node of nodes) {
    const k = sum.get(node.id) ?? 0;
    const ratio = Math.sqrt(k / node.weight) * STABILITY_DT;
    worst = Math.max(worst, ratio);
    if (ratio > STABILITY_OK) {
      const safeMass = k * (STABILITY_DT / STABILITY_OK) ** 2;
      offenders.push({ nodeId: node.id, ratio, weight: node.weight, springSum: k, message: `node ${node.id} ${node.weight.toFixed(2)} kg with ~${si(k)} of beams: add mass (≥ ${safeMass.toFixed(2)} kg) or soften its beams` });
    }
  }
  offenders.sort((a, b) => b.ratio - a.ratio);
  return { verdict: worst > STABILITY_UNSTABLE ? 'unstable' : worst > STABILITY_OK ? 'marginal' : 'ok', worst, offenders };
}

/** Spring lookup from part presets and attachment styles. */
export function presetSprings(partPreset: (partId: string) => BeamPresetId | undefined, partAttachment: (partId: string) => AttachmentStyle | undefined): SpringLookup {
  return {
    spring: (b) => {
      if (b.kind === 'attach') return ATTACHMENT_VALUES[partAttachment(b.partId) ?? 'bolted'].beamSpring;
      const preset = BEAM_PRESET_VALUES[partPreset(b.partId) ?? 'panel_metal'];
      return b.kind === 'brace' ? preset.beamSpring * preset.braceSpringFactor : preset.beamSpring;
    },
  };
}

// ---------------------------------------------------------------- refNodes

/**
 * refNodes from the body's nodes (BeamNG space: +X left, +Y rear, +Z up):
 * ref near the floor centre, back behind it, left to its left, up above it,
 * leftCorner/rightCorner at the front-lower corners.
 */
export function placeRefNodes(body: readonly StructNode[]): { ref: string; back: string; left: string; up: string; leftCorner: string; rightCorner: string } | null {
  if (body.length < 6) return null;
  const xs = body.map((n) => n.pos[0]);
  const ys = body.map((n) => n.pos[1]);
  const zs = body.map((n) => n.pos[2]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const zLow = Math.min(...zs);
  const zHigh = Math.max(...zs);
  const nearest = (target: [number, number, number], exclude: Set<string>) => {
    let best: StructNode | null = null;
    let bd = Infinity;
    for (const n of body) {
      if (exclude.has(n.id)) continue;
      const d = Math.hypot(n.pos[0] - target[0], n.pos[1] - target[1], n.pos[2] - target[2]);
      if (d < bd) {
        bd = d;
        best = n;
      }
    }
    return best!;
  };
  const used = new Set<string>();
  const pick = (t: [number, number, number]) => {
    const n = nearest(t, used);
    used.add(n.id);
    return n;
  };
  const span = Math.max(Math.max(...ys) - Math.min(...ys), 1);
  // The game takes the car's own axes from ref → back and ref → left: what counts is how straight those
  // run, not how near a chosen spot the node is. (The nearest node to the left of a car generated in
  // rows was 32 cm up its side: the game saw the parked car leaning 22°.)
  const straight = (from: StructNode, axis: 0 | 1 | 2, reach: number) => {
    let best: { n: StructNode; off: number } | null = null;
    for (const n of body) {
      const d = [0, 1, 2].map((k) => n.pos[k]! - from.pos[k]!);
      const along = d[axis]!;
      if (n === from || along < 0.25) continue;
      // Off line as an angle, and a little for being far from the usual distance.
      const off = Math.hypot(...d.filter((_, k) => k !== axis)) / along + 0.05 * Math.abs(along - reach);
      if (!best || off < best.off) best = { n, off };
    }
    return best;
  };
  const height = (zHigh - zLow) * 0.5;
  const floor = [...body].map((n) => ({ n, d: Math.hypot(n.pos[0] - cx, n.pos[1] - cy, n.pos[2] - zLow) })).sort((a, b) => a.d - b.d).slice(0, 24);
  let axes: { ref: StructNode; back: StructNode; left: StructNode; up: StructNode; cost: number } | null = null;
  for (const { n, d } of floor) {
    const [b, l, u] = [straight(n, 1, span * 0.25), straight(n, 0, span * 0.2), straight(n, 2, height)];
    if (!b || !l || !u) continue;
    const cost = b.off + l.off + u.off + 0.3 * (d - floor[0]!.d);
    if (!axes || cost < axes.cost) axes = { ref: n, back: b.n, left: l.n, up: u.n, cost };
  }
  if (axes && new Set([axes.ref, axes.back, axes.left, axes.up]).size < 4) axes = null;
  const ref = axes?.ref ?? pick([cx, cy, zLow]);
  if (axes) for (const n of [axes.ref, axes.back, axes.left, axes.up]) used.add(n.id);
  const back = axes?.back ?? pick([ref.pos[0], ref.pos[1] + span * 0.25, ref.pos[2]]);
  const left = axes?.left ?? pick([ref.pos[0] + span * 0.2, ref.pos[1], ref.pos[2]]);
  const up = axes?.up ?? pick([ref.pos[0], ref.pos[1], ref.pos[2] + height]);
  const yFront = Math.min(...ys);
  const leftCorner = pick([Math.max(...xs), yFront, zLow]);
  const rightCorner = pick([Math.min(...xs), yFront, zLow]);
  return { ref: ref.id, back: back.id, left: left.id, up: up.id, leftCorner: leftCorner.id, rightCorner: rightCorner.id };
}

/** How far (degrees) the axes the game takes from these nodes lean from the car's own. */
export function refLean(r: { ref: string; back: string; left: string; up: string }, body: readonly StructNode[]): number {
  const at = (id: string) => body.find((n) => n.id === id)?.pos;
  const [ref, back, left, up] = [at(r.ref), at(r.back), at(r.left), at(r.up)];
  if (!ref || !back || !left || !up) return 90;
  const lean = (p: StructNode['pos'], axis: 0 | 1 | 2) => {
    const d = [0, 1, 2].map((k) => p[k]! - ref[k]!);
    return (Math.atan2(Math.hypot(...d.filter((_, k) => k !== axis)), d[axis]!) * 180) / Math.PI;
  };
  // Up is taken as it stands, from ref to up: a copied 200BX whose up point was 37 cm further back read 21° of it all the time.
  return Math.max(lean(back, 1), lean(left, 0), lean(up, 2));
}
