import { beforeAll, describe, expect, it } from 'vitest';
import shipped from '../../src/shared/taxonomy/taxonomy.json';
import { TaxonomyFileSchema } from '../../src/shared/taxonomy/schema';
import { Classifier } from '../../src/shared/taxonomy/classify';
import { createEmptyProject } from '../../src/shared/project/io';
import { assignMeshes, createPart } from '../../src/shared/parts/ops';
import { ProjectSchema, type Project } from '../../src/shared/project/schema';
import { meshoptReady } from '../../src/shared/proxy/shapes';
import type { ProxyMesh } from '../../src/shared/proxy/mesh';
import { generateStructure, hingeUp, nodePrefix } from '../../src/shared/proxy/generate';
import { PHYSICS_DT } from '../../src/shared/proxy/stability';
import { buildJbeamFiles } from '../../src/shared/export/jbeam';
import { HINGE_DEFAULTS } from '../../src/shared/hinges/schema';
import { HYDRO_DEFAULTS } from '../../src/shared/hydros/schema';
import { isJbeamObject, parseJbeam, type JbeamObject } from '../../src/shared/jbeam/parse';
import { readTable } from '../../src/shared/jbeam/tables';

/**
 * Every setting at the ends of what the app lets you enter: the exported car must still be one the
 * game can hold together. The springs and dampers written into the file are added up at each node,
 * the way the game's 2000 Hz step meets them.
 */

const tax = new Classifier(TaxonomyFileSchema.parse(shipped).entries);

function box(w: number, y0: number, y1: number, z0: number, z1: number, n = 3): ProxyMesh {
  const p: number[] = [];
  const idx: number[] = [];
  const face = (o: number[], u: number[], v: number[]) => {
    const b = p.length / 3;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) p.push(o[0]! + (u[0]! * i + v[0]! * j) / n, o[1]! + (u[1]! * i + v[1]! * j) / n, o[2]! + (u[2]! * i + v[2]! * j) / n);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const a = b + i * (n + 1) + j;
        idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
      }
  };
  const [W, L, H] = [2 * w, y1 - y0, z1 - z0];
  face([-w, y0, z0], [0, L, 0], [W, 0, 0]);
  face([-w, y0, z1], [W, 0, 0], [0, L, 0]);
  face([-w, y0, z0], [W, 0, 0], [0, 0, H]);
  face([-w, y1, z0], [0, 0, H], [W, 0, 0]);
  face([-w, y0, z0], [0, 0, H], [0, L, 0]);
  face([w, y0, z0], [0, L, 0], [0, 0, H]);
  return { positions: new Float32Array(p), index: new Uint32Array(idx) };
}

type Settings = Partial<Project['proxy']['parts'][string]>;

/** A body with a boot lid on hinges, a ram under it and a wing on it. */
function car(opts: { body?: Settings; lid?: Settings; hinge?: Partial<Project['hinges'][number]>; ram?: Partial<NonNullable<Project['hydros']>[number]>; variables?: Project['variables'] } = {}): Project {
  const doc = createEmptyProject({ name: 'Test Car', slug: 'test' }, '0.1.0', new Date('2026-01-01T00:00:00Z'));
  const body = createPart(doc, tax, { taxonomyId: 'body', id: 'p_body' });
  const lid = createPart(doc, tax, { taxonomyId: 'trunk', id: 'p_lid', parentPartId: body.id });
  const wing = createPart(doc, tax, { taxonomyId: 'spoiler', id: 'p_wing', parentPartId: lid.id });
  const meshes = [
    { partId: body.id, mesh: box(0.8, -2, 2, 0.2, 1.1, 6) },
    { partId: lid.id, mesh: box(0.6, 1.1, 1.95, 1.12, 1.18, 3) },
    { partId: wing.id, mesh: box(0.6, 1.8, 2, 1.3, 1.34, 2) },
  ];
  for (const m of meshes) assignMeshes(doc, [`s:${m.partId}`], m.partId);
  generateStructure(doc, tax, meshes);
  const setting = (id: string, s?: Settings) => void (s && (doc.proxy.parts[id] = { ...doc.proxy.parts[id]!, ...s }));
  setting(body.id, opts.body);
  setting(lid.id, opts.lid);
  if (opts.body || opts.lid) generateStructure(doc, tax, meshes);
  doc.hinges.push({ id: 'h', partId: lid.id, axis: [[-0.5, 1.1, 1.15], [0.5, 1.1, 1.15]], openAngle: 80, direction: 1, latch: [0, 1.95, 1.15], handles: [], action: 'trunk', ...HINGE_DEFAULTS, ...opts.hinge });
  const entry = tax.entry('trunk')!;
  expect(hingeUp(doc, lid, entry)).toBe(true);
  const prefix = nodePrefix(lid, entry);
  const own = doc.nodes.filter((n) => n.partId === lid.id && n.id.startsWith(prefix) && !/(h1|h2|lt|lb)\d*$/.test(n.id)).sort((a, b) => b.pos[1] - a.pos[1])[0]!;
  const foot = doc.nodes.filter((n) => n.partId === body.id).sort((a, b) => Math.hypot(a.pos[0] - own.pos[0], a.pos[1] - own.pos[1], a.pos[2] - 0.5) - Math.hypot(b.pos[0] - own.pos[0], b.pos[1] - own.pos[1], b.pos[2] - 0.5))[0]!;
  doc.hydros = [{ id: 'r', partId: body.id, label: 'Ram', id1: foot.id, id2: own.id, input: 'steering_input', ...HYDRO_DEFAULTS, ...opts.ram }];
  if (opts.variables) doc.variables = opts.variables;
  expect(ProjectSchema.safeParse(doc).error?.issues ?? []).toEqual([]);
  return doc;
}

/** The worst node of the exported car: √(Σk/m)·Δt, and c·Δt/m for all its dampers and for any one end stop. */
function worst(doc: Project, at: { mass?: number; stiffness?: number } = {}) {
  const names = new Map(Object.keys(doc.assignments).map((k) => [k, k.replace(/\W/g, '_')]));
  const weight = new Map<string, number>();
  const k = new Map<string, number>();
  const c = new Map<string, number>();
  let stop = 0;
  const stops: [string, number][] = [];
  const num = (v: unknown, scale: number): number => {
    if (typeof v === 'number') return v;
    // "$=$name*123": a value the game's sliders scale.
    const m = typeof v === 'string' ? /\*\s*\(?([\d.]+)/.exec(v) ?? /([\d.]+)\s*\*/.exec(v) : null;
    return m ? Number(m[1]) * scale : 0;
  };
  for (const f of buildJbeamFiles(doc, tax, { meshNames: names, author: 'x' })) {
    expect(f.text).not.toMatch(/\b(NaN|Infinity|undefined)\b/);
    const v = parseJbeam(f.text).value;
    if (!isJbeamObject(v)) throw new Error(`${f.file} does not read back`);
    for (const p of Object.values(v) as JbeamObject[]) {
      if (Array.isArray(p.nodes)) for (const r of readTable(p.nodes).records) weight.set(r.values.id as string, num(r.options.nodeWeight, at.mass ?? 1));
      for (const section of ['beams', 'hydros'] as const) {
        if (!Array.isArray(p[section])) continue;
        for (const r of readTable(p[section]).records) {
          const ends = [r.values['id1:'] as string, r.values['id2:'] as string];
          if (r.options.beamType === '|BOUNDED') {
            for (const e of ends) stops.push([e, num(r.options.beamLimitDamp, 1)]);
            continue;
          }
          for (const e of ends) {
            k.set(e, (k.get(e) ?? 0) + num(r.options.beamSpring, at.stiffness ?? 1));
            c.set(e, (c.get(e) ?? 0) + num(r.options.beamDamp, 1));
          }
        }
      }
    }
  }
  let spring = 0;
  let damp = 0;
  for (const [id, m] of weight) {
    expect(m).toBeGreaterThan(0);
    spring = Math.max(spring, Math.sqrt((k.get(id) ?? 0) / m) * PHYSICS_DT);
    damp = Math.max(damp, ((c.get(id) ?? 0) / m) * PHYSICS_DT);
  }
  for (const [id, x] of stops) stop = Math.max(stop, (x / weight.get(id)!) * PHYSICS_DT);
  return { spring, damp, stop, kg: [...weight.values()].reduce((a, b) => a + b, 0) };
}

/** What the game's own cars reach is about 2.1 at their worst node in a hundred. */
const holds = (w: ReturnType<typeof worst>) => {
  expect(w.spring).toBeLessThan(2.1);
  expect(w.damp).toBeLessThan(1);
  expect(w.stop).toBeLessThan(2);
};

beforeAll(async () => {
  await meshoptReady;
});

describe('every setting at its extremes exports a car that holds together', () => {
  it('as it comes', () => holds(worst(car())));

  const part: [string, Settings][] = [
    ['least detail', { detail: 0 }],
    ['most detail', { detail: 1 }],
    ['no bracing', { bracing: 'none' }],
    ['heavy bracing', { bracing: 'heavy' }],
    ['a feather', { massKg: 0.5 }],
    ['five tonnes', { massKg: 5000 }],
    ['not symmetrical, deep inset', { symmetry: false, inset: 0.2 }],
    ['tiny edges', { maxEdge: 0.05, minEdge: 0 }],
    ['huge edges', { maxEdge: 10, minEdge: 5 }],
    ['welded', { attachment: 'welded' }],
    ['clipped', { attachment: 'clipped' }],
    ['every row and column', { mode: 'lattice', detail: 1 }],
    ['aero at its most', { aero: { mode: 'custom', lift: 500, stall: 1.5, drag: 500 } }],
    ['aero at its least', { aero: { mode: 'custom', lift: -200, stall: 0.05, drag: 0 } }],
  ];
  it.each(part)('a lid set to %s', (_, s) => holds(worst(car({ lid: s }))));
  it.each(part.filter(([n]) => !/feather|aero/.test(n)))('a body set to %s', (_, s) => holds(worst(car({ body: s }))));

  it.each([
    ['stiffest', { stiffness: 1e8, damping: 10_000, strength: 1e7, latchStrength: 1e7 }],
    ['softest', { stiffness: 1000, damping: 0, strength: 100, latchStrength: 100 }],
    ['hardest stop and pop', { stopSpring: 1e6, stopDamp: 1e5, popForce: 150_000 }],
    ['no stop or pop', { stopSpring: 0, stopDamp: 0, popForce: 0 }],
    ['barely opening', { openAngle: 5 }],
    ['opening right over, held open', { openAngle: 180, holdOpen: true }],
  ] as [string, Partial<Project['hinges'][number]>][])('a hinge at its %s', (_, hinge) => holds(worst(car({ hinge }))));

  it.each([
    ['strongest and fastest', { spring: 1e8, damp: 1e5, strength: 1e8, inRate: 20, outRate: 20, inLimit: 0.05, outLimit: 5, inputFactor: 10 }],
    ['weakest and slowest', { spring: 1000, damp: 0, strength: 1000, inRate: 0.01, outRate: 0.01, inLimit: 1, outLimit: 1, inputFactor: -10 }],
  ])('a ram at its %s', (_, ram) => holds(worst(car({ ram }))));

  it('with the weight slider right down and the stiffness right up in the game', () => {
    const variables: Project['variables'] = [
      { id: 'a', partId: 'p_body', setting: 'mass', min: 0.25, max: 4, default: 1 },
      { id: 'b', partId: 'p_body', setting: 'stiffness', min: 0.25, max: 4, default: 1 },
    ];
    holds(worst(car({ variables }), { mass: 0.25, stiffness: 4 }));
  });

  it('and weighs no more than it has to for it', () => {
    const plain = worst(car()).kg;
    expect(worst(car({ hinge: { stiffness: 1e8, damping: 10_000 } })).kg).toBeLessThan(plain * 1.15);
    expect(worst(car({ ram: { spring: 1e8, damp: 1e5 } })).kg).toBeLessThan(plain * 1.15);
  });
});
