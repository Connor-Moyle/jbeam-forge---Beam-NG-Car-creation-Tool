import { couplersOf, openTags } from '@shared/systems/couplers';
import { BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, Group, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, SphereGeometry } from 'three';
import type { Project } from '@shared/project/schema';
import type { TaxonomyEntry } from '@shared/taxonomy/schema';
import { resolveToken } from '@renderer/ui/tokens';

/**
 * Generated structure drawn over the model: nodes as instanced spheres,
 * beams as line segments (edge = part category colour, brace = dimmer,
 * attach = warning colour). BeamNG space; lives under the viewport's
 * rotated root. Owns all its GPU resources.
 */

export interface StructureData {
  nodePositions: Float32Array;
  nodeColors: Float32Array;
  beamPositions: Float32Array;
  beamColors: Float32Array;
  /** Filled triangles (selection highlight): 9 floats each. */
  triPositions?: Float32Array;
  /** Aero view: the triangles that catch air, 9 floats each, coloured by how (vertex colours). */
  aeroPositions?: Float32Array;
  aeroColors?: Float32Array;
}

/** What the aero view needs to know about a part: its triangles' values (null = no aero). */
export type AeroOf = (partId: string) => { lift: number; drag: number } | null;

/**
 * The aero view: every collision triangle of a part that catches air, in the accent colour where it
 * makes downforce (faces looking up on a part with lift; stronger colour for more), warm where it
 * only pushes air (drag).
 */
export function aeroTriangles(doc: Pick<Project, 'nodes' | 'tris'>, aeroOf: AeroOf, only?: ReadonlySet<string>): { positions: Float32Array; colors: Float32Array } {
  const pos = new Map(doc.nodes.map((n) => [n.id, n.pos] as const));
  const lift = new Color(resolveToken('accent') || undefined);
  const drag = new Color(resolveToken('warning') || undefined);
  const out: number[] = [];
  const col: number[] = [];
  const cache = new Map<string, ReturnType<AeroOf>>();
  for (const t of doc.tris) {
    if (only && !only.has(t.partId)) continue;
    if (!cache.has(t.partId)) cache.set(t.partId, aeroOf(t.partId));
    const a = cache.get(t.partId);
    if (!a) continue;
    const [p, q, r] = t.ids.map((id) => pos.get(id));
    if (!p || !q || !r) continue;
    const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    const v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
    const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const len = Math.hypot(n[0]!, n[1]!, n[2]!);
    const up = len > 0 && n[2]! / len > 0.6;
    const makesLift = up && a.lift > 0;
    // Strength: downforce (lift up to ~100) or drag (up to ~60) as 0.35…1 of the colour.
    const k = 0.35 + 0.65 * Math.min(1, makesLift ? a.lift / 100 : a.drag / 60);
    const c = makesLift ? lift : drag;
    out.push(...p, ...q, ...r);
    for (let i = 0; i < 3; i++) col.push(c.r * k, c.g * k, c.b * k);
  }
  return { positions: new Float32Array(out), colors: new Float32Array(col) };
}

const CATEGORY_TOKEN: Record<string, Parameters<typeof resolveToken>[0]> = {
  'Body & Structure': 'cat-body',
  Panels: 'cat-panel',
  'Bumpers & Aero': 'cat-panel',
  'Exterior Trim': 'cat-panel',
  Lights: 'cat-light',
  Glass: 'cat-glass',
  Interior: 'cat-interior',
  Mechanical: 'cat-mechanical',
};

/** Flatten the document's structure into GPU-ready arrays. */
/** `only`: focus mode draws just these parts' nodes and beams (their attachment beams included). */
export function structureData(
  doc: Pick<Project, 'nodes' | 'beams' | 'parts'> & Partial<Pick<Project, 'hydros'>>,
  entry: (id: string) => TaxonomyEntry | undefined,
  only?: ReadonlySet<string>,
  /** Live drag preview: positions that override the document's. */
  moved?: ReadonlyMap<string, [number, number, number]> | null,
): StructureData {
  const colorOf = new Map<string, Color>();
  const partColor = (partId: string) => {
    let c = colorOf.get(partId);
    if (!c) {
      const cat = entry(doc.parts.find((p) => p.id === partId)?.taxonomyId ?? '')?.category;
      c = new Color(resolveToken(CATEGORY_TOKEN[cat ?? ''] ?? 'cat-misc') || undefined);
      colorOf.set(partId, c);
    }
    return c;
  };
  const attach = new Color(resolveToken('warning') || undefined);
  const pos = new Map<string, [number, number, number]>();
  for (const n of doc.nodes) pos.set(n.id, moved?.get(n.id) ?? n.pos);
  const nodes = only ? doc.nodes.filter((n) => only.has(n.partId)) : doc.nodes;
  const nodePositions = new Float32Array(nodes.length * 3);
  const nodeColors = new Float32Array(nodes.length * 3);
  nodes.forEach((n, i) => {
    nodePositions.set(pos.get(n.id)!, i * 3);
    const c = partColor(n.partId);
    nodeColors.set([c.r, c.g, c.b], i * 3);
  });
  const beamPositions: number[] = [];
  const beamColors: number[] = [];
  for (const b of doc.beams) {
    if (only && !only.has(b.partId)) continue;
    const a = pos.get(b.id1);
    const c = pos.get(b.id2);
    if (!a || !c) continue;
    beamPositions.push(...a, ...c);
    const col = b.kind === 'attach' ? attach : partColor(b.partId);
    const k = b.kind === 'brace' ? 0.45 : 1;
    for (let i = 0; i < 2; i++) beamColors.push(col.r * k, col.g * k, col.b * k);
  }
  // Hydraulic rams (Moving parts → Hydraulics): a bright line between their two nodes, so you can see what each joins.
  const ram = new Color(resolveToken('success') || undefined);
  for (const h of doc.hydros ?? []) {
    if (only && !only.has(h.partId)) continue;
    const a = pos.get(h.id1);
    const c = pos.get(h.id2);
    if (!a || !c) continue;
    beamPositions.push(...a, ...c);
    for (let i = 0; i < 2; i++) beamColors.push(ram.r, ram.g, ram.b);
  }
  // Couplers (Systems): a star on each node that grabs, a line to what it holds, a smaller star on what is there for another vehicle.
  const coupled = new Color(resolveToken('accent') || undefined);
  const part = only ? new Map(doc.nodes.map((n) => [n.id, n.partId])) : null;
  const line = (a: readonly number[], b: readonly number[]) => {
    beamPositions.push(a[0]!, a[1]!, a[2]!, b[0]!, b[1]!, b[2]!);
    for (let i = 0; i < 2; i++) beamColors.push(coupled.r, coupled.g, coupled.b);
  };
  const star = (id: string, size: number) => {
    const p = pos.get(id);
    if (!p || (part && !only!.has(part.get(id) ?? ''))) return;
    for (let k = 0; k < 3; k++) line(p.map((x, i) => (i === k ? x - size : x)), p.map((x, i) => (i === k ? x + size : x)));
  };
  for (const c of couplersOf(doc)) {
    star(c.node, 0.05);
    for (const id of c.holds) {
      const [a, b] = [pos.get(c.node), pos.get(id)];
      if (a && b && (!part || only!.has(part.get(c.node) ?? ''))) line(a, b);
    }
  }
  for (const t of openTags(doc)) star(t.node, 0.03);
  return { nodePositions, nodeColors, beamPositions: new Float32Array(beamPositions), beamColors: new Float32Array(beamColors) };
}

export class StructureOverlay {
  readonly root = new Group();
  private nodes: InstancedMesh | null = null;
  private beams: LineSegments | null = null;
  private tris: Mesh | null = null;
  private aero: Mesh | null = null;
  private readonly aeroMaterial = new MeshBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.55, side: DoubleSide });
  private readonly triMaterial = new MeshBasicMaterial({ depthTest: false, transparent: true, opacity: 0.35, side: DoubleSide });
  private readonly sphere = new SphereGeometry(1, 8, 6);
  private readonly nodeMaterial = new MeshBasicMaterial({ depthTest: false, transparent: true, opacity: 0.95 });
  private readonly beamMaterial = new LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.8 });
  /** Node sphere radius of the last set() (m). */
  nodeRadius = 0.012;
  /** Aero view with nodes & beams hidden: only the coloured triangles show. */
  private aeroOnly = false;

  setAeroOnly(on: boolean): void {
    this.aeroOnly = on;
    this.applyAeroOnly();
  }

  private applyAeroOnly(): void {
    if (this.nodes) this.nodes.visible = !this.aeroOnly;
    if (this.beams) this.beams.visible = !this.aeroOnly;
  }

  constructor() {
    this.root.renderOrder = 3;
  }

  set(data: StructureData | null, nodeRadius: number): void {
    this.clear();
    if (nodeRadius > 0) this.nodeRadius = nodeRadius;
    if (!data || data.nodePositions.length === 0) return;
    const count = data.nodePositions.length / 3;
    const nodes = new InstancedMesh(this.sphere, this.nodeMaterial, count);
    const m = new Matrix4();
    const c = new Color();
    for (let i = 0; i < count; i++) {
      m.makeScale(nodeRadius, nodeRadius, nodeRadius).setPosition(data.nodePositions[i * 3]!, data.nodePositions[i * 3 + 1]!, data.nodePositions[i * 3 + 2]!);
      nodes.setMatrixAt(i, m);
      nodes.setColorAt(i, c.setRGB(data.nodeColors[i * 3]!, data.nodeColors[i * 3 + 1]!, data.nodeColors[i * 3 + 2]!));
    }
    nodes.renderOrder = 4;
    nodes.frustumCulled = false;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(data.beamPositions, 3));
    g.setAttribute('color', new BufferAttribute(data.beamColors, 3));
    const beams = new LineSegments(g, this.beamMaterial);
    beams.renderOrder = 3;
    beams.frustumCulled = false;
    this.nodes = nodes;
    this.beams = beams;
    this.root.add(beams, nodes);
    if (data.triPositions?.length) {
      const tg = new BufferGeometry();
      tg.setAttribute('position', new BufferAttribute(data.triPositions, 3));
      this.triMaterial.color.setRGB(data.nodeColors[0] ?? 1, data.nodeColors[1] ?? 1, data.nodeColors[2] ?? 1);
      const tris = new Mesh(tg, this.triMaterial);
      tris.renderOrder = 2;
      tris.frustumCulled = false;
      this.tris = tris;
      this.root.add(tris);
    }
    if (data.aeroPositions?.length && data.aeroColors) {
      const ag = new BufferGeometry();
      ag.setAttribute('position', new BufferAttribute(data.aeroPositions, 3));
      ag.setAttribute('color', new BufferAttribute(data.aeroColors, 3));
      const aero = new Mesh(ag, this.aeroMaterial);
      aero.renderOrder = 2;
      aero.frustumCulled = false;
      this.aero = aero;
      this.root.add(aero);
    }
    this.applyAeroOnly();
  }

  private clear(): void {
    if (this.nodes) {
      this.root.remove(this.nodes);
      this.nodes.dispose();
      this.nodes = null;
    }
    if (this.beams) {
      this.root.remove(this.beams);
      this.beams.geometry.dispose();
      this.beams = null;
    }
    if (this.tris) {
      this.root.remove(this.tris);
      this.tris.geometry.dispose();
      this.tris = null;
    }
    if (this.aero) {
      this.root.remove(this.aero);
      this.aero.geometry.dispose();
      this.aero = null;
    }
  }

  dispose(): void {
    this.clear();
    this.sphere.dispose();
    this.nodeMaterial.dispose();
    this.beamMaterial.dispose();
    this.triMaterial.dispose();
    this.aeroMaterial.dispose();
  }
}

/**
 * Live physics view (Test Mode): the same node/beam drawing, updated in place
 * every frame from the solver, beams coloured by stress (|force| / strength):
 * success → warning → danger. Broken beams are hidden.
 */
export class LiveOverlay {
  readonly root = new Group();
  private nodes: InstancedMesh | null = null;
  private beams: LineSegments | null = null;
  private beamA: Uint32Array | null = null;
  private beamB: Uint32Array | null = null;
  private readonly sphere = new SphereGeometry(1, 8, 6);
  private readonly nodeMaterial = new MeshBasicMaterial({ depthTest: false, transparent: true, opacity: 0.95 });
  private readonly beamMaterial = new LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.9 });
  private readonly low = new Color(resolveToken('success') || undefined);
  private readonly mid = new Color(resolveToken('warning') || undefined);
  private readonly high = new Color(resolveToken('danger') || undefined);
  private readonly nodeColor = new Color(resolveToken('text-0') || undefined);
  private radius = 0.012;
  private key: unknown = null;
  private readonly obstacleRoot = new Group();
  private readonly obstacleMaterial = new MeshBasicMaterial({ color: new Color(resolveToken('text-2') || undefined), transparent: true, opacity: 0.45, depthWrite: false });
  private obstacleKey: unknown = null;

  constructor() {
    this.root.renderOrder = 5;
    this.root.add(this.obstacleRoot);
  }

  /** Crash-scenario obstacles: poles as cylinders, walls as thin boxes (BeamNG space, Z up). */
  setObstacles(obstacles: readonly { kind: 'pole' | 'wall'; x: number; y: number; radius?: number; nx?: number; ny?: number; halfWidth?: number }[] | undefined, height: number): void {
    if (obstacles === this.obstacleKey) return;
    this.obstacleKey = obstacles;
    for (const c of [...this.obstacleRoot.children]) {
      this.obstacleRoot.remove(c);
      (c as Mesh).geometry.dispose();
    }
    for (const o of obstacles ?? []) {
      if (o.kind === 'pole') {
        const r = o.radius ?? 0.15;
        const mesh = new Mesh(new CylinderGeometry(r, r, height, 20), this.obstacleMaterial);
        mesh.rotation.x = Math.PI / 2; // cylinder axis Y → Z (up)
        mesh.position.set(o.x, o.y, height / 2);
        this.obstacleRoot.add(mesh);
      } else {
        const w = Number.isFinite(o.halfWidth ?? Infinity) ? (o.halfWidth ?? 1) * 2 : 8;
        const mesh = new Mesh(new BoxGeometry(w, 0.2, height), this.obstacleMaterial);
        mesh.position.set(o.x, o.y - 0.1 * (o.ny ?? 1), height / 2);
        mesh.rotation.z = Math.atan2(o.nx ?? 0, o.ny ?? 1);
        this.obstacleRoot.add(mesh);
      }
    }
  }

  /** Rebuild buffers when the model changes; otherwise update in place. */
  update(model: { beamA: Uint32Array; beamB: Uint32Array; mass: Float64Array } | null, positions: Float32Array | null, stress: Float32Array | null, radius: number): void {
    if (!model || !positions) {
      this.clear();
      return;
    }
    if (this.key !== model) {
      this.clear();
      this.key = model;
      this.radius = radius;
      this.beamA = model.beamA;
      this.beamB = model.beamB;
      const n = model.mass.length;
      this.nodes = new InstancedMesh(this.sphere, this.nodeMaterial, n);
      this.nodes.frustumCulled = false;
      for (let i = 0; i < n; i++) this.nodes.setColorAt(i, this.nodeColor);
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(model.beamA.length * 6), 3));
      g.setAttribute('color', new BufferAttribute(new Float32Array(model.beamA.length * 6), 3));
      this.beams = new LineSegments(g, this.beamMaterial);
      this.beams.frustumCulled = false;
      this.root.add(this.beams, this.nodes);
    }
    const nodes = this.nodes!;
    const m = new Matrix4();
    const r = this.radius;
    for (let i = 0; i < nodes.count; i++) {
      m.makeScale(r, r, r).setPosition(positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!);
      nodes.setMatrixAt(i, m);
    }
    nodes.instanceMatrix.needsUpdate = true;
    const pos = this.beams!.geometry.getAttribute('position') as BufferAttribute;
    const col = this.beams!.geometry.getAttribute('color') as BufferAttribute;
    const pa = pos.array as Float32Array;
    const ca = col.array as Float32Array;
    const c = new Color();
    for (let b = 0; b < this.beamA!.length; b++) {
      const a = this.beamA![b]! * 3;
      const e = this.beamB![b]! * 3;
      const s = stress ? stress[b]! : 0;
      if (s < 0) {
        // Broken: collapse to a point so it disappears.
        for (let k = 0; k < 6; k++) pa[b * 6 + k] = positions[a + (k % 3)]!;
        continue;
      }
      pa.set([positions[a]!, positions[a + 1]!, positions[a + 2]!, positions[e]!, positions[e + 1]!, positions[e + 2]!], b * 6);
      const t = Math.min(1, s);
      if (t < 0.5) c.copy(this.low).lerp(this.mid, t * 2);
      else c.copy(this.mid).lerp(this.high, (t - 0.5) * 2);
      ca.set([c.r, c.g, c.b, c.r, c.g, c.b], b * 6);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
  }

  /** Nearest node to a canvas point (px), within `maxPx`. */
  pickNode(project: (x: number, y: number, z: number) => [number, number] | null, positions: Float32Array, px: number, py: number, maxPx = 18): number | null {
    let best: number | null = null;
    let bd = maxPx;
    for (let i = 0; i < positions.length / 3; i++) {
      const p = project(positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!);
      if (!p) continue;
      const d = Math.hypot(p[0] - px, p[1] - py);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  }

  private clear(): void {
    if (this.nodes) {
      this.root.remove(this.nodes);
      this.nodes.dispose();
      this.nodes = null;
    }
    if (this.beams) {
      this.root.remove(this.beams);
      this.beams.geometry.dispose();
      this.beams = null;
    }
    this.key = null;
  }

  dispose(): void {
    this.clear();
    this.setObstacles(undefined, 0);
    this.sphere.dispose();
    this.nodeMaterial.dispose();
    this.beamMaterial.dispose();
    this.obstacleMaterial.dispose();
  }
}

/** Edit-mode selection highlight: selected nodes and beams in the accent colour. */
export function selectionData(positions: ReadonlyMap<string, [number, number, number]>, nodes: readonly string[], beams: readonly [string, string][], tris: readonly (readonly string[])[] = []): StructureData {
  const accent = new Color(resolveToken('accent') || undefined);
  // A picked triangle shows its corners and edges too.
  const triNodes = tris.flat();
  const triEdges = tris.flatMap((t) => [[t[0]!, t[1]!], [t[1]!, t[2]!], [t[2]!, t[0]!]] as [string, string][]);
  beams = triEdges.length ? [...beams, ...triEdges] : beams;
  nodes = triNodes.length ? [...new Set([...nodes, ...triNodes])] : nodes;
  const tp: number[] = [];
  for (const t of tris) {
    const ps = t.map((id) => positions.get(id));
    if (ps.every((p) => !!p)) for (const p of ps) tp.push(...p);
  }
  const picked = nodes.map((id) => positions.get(id)).filter((p): p is [number, number, number] => !!p);
  const nodePositions = new Float32Array(picked.flat());
  const nodeColors = new Float32Array(picked.flatMap(() => [accent.r, accent.g, accent.b]));
  const bp: number[] = [];
  for (const [a, b] of beams) {
    const pa = positions.get(a);
    const pb = positions.get(b);
    if (pa && pb) bp.push(...pa, ...pb);
  }
  return { nodePositions, nodeColors, beamPositions: new Float32Array(bp), beamColors: new Float32Array(bp.length).map((_, i) => [accent.r, accent.g, accent.b][i % 3]!), ...(tp.length ? { triPositions: new Float32Array(tp) } : {}) };
}
