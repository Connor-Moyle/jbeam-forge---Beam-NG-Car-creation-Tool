import { describe, expect, it } from 'vitest';
import shipped from '../../src/shared/taxonomy/taxonomy.json';
import { buildJbeamFiles } from '../../src/shared/export/jbeam';
import { parseJbeam, type JbeamObject } from '../../src/shared/jbeam/parse';
import { emptyEdits } from '../../src/shared/project/schema';
import { createPart } from '../../src/shared/parts/ops';
import { createEmptyProject } from '../../src/shared/project/io';
import { Classifier } from '../../src/shared/taxonomy/classify';
import { TaxonomyFileSchema } from '../../src/shared/taxonomy/schema';

const tax = new Classifier(TaxonomyFileSchema.parse(shipped).entries);

/** A car copied from the game with another car's engine and front axle to choose, its own engine sitting on its own subframe. */
const car = () => {
  const doc = createEmptyProject({ name: 'Test Car', slug: 'test' }, '0.1.0', new Date('2026-01-01T00:00:00Z'));
  createPart(doc, tax, { taxonomyId: 'body', id: 'p_body' });
  const at = (x: number, y: number, z: number): [number, number, number] => [x, y, z];
  const points = [at(0.5, -1.2, 0.3), at(-0.5, -1.2, 0.3), at(0.5, -0.6, 0.3), at(-0.5, -0.6, 0.3), at(0.5, -1, 0.8), at(-0.5, -1, 0.8), at(0.5, 1, 0.3), at(-0.5, 1, 0.3)];
  points.forEach((pos, i) => doc.nodes.push({ id: `b${i}`, pos, weight: 3.2, partId: 'p_body', asInGame: true }));
  for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) doc.beams.push({ id1: `b${i}`, id2: `b${j}`, kind: 'edge', partId: 'p_body', manual: true, options: { beamSpring: 6e6, beamDamp: 100, beamDeform: 1e5, beamStrength: 4e5 } } as never);
  for (const id of ['en', 'e2', 'fs', 'f2']) doc.sources.push({ id, placement: { position: [0, 0, 0], rotation: [0, 0, 0], scale: 1 } } as never);
  const fit = (setId: string, sourceId: string) => ({ setId, name: setId, vehicle: 'Car', type: '', sourceId, tuning: {}, edits: emptyEdits() });
  const home = { joints: [], without: [] };
  doc.powertrain.engine = { ...fit('car/e', 'en'), home };
  doc.powertrain.alternates = [fit('van/e', 'e2')];
  doc.axles.push({ id: 'a1', name: 'Front', y: -1.2, track: 1.4, steered: true, tuning: {}, ownMeshes: [], fitted: { setId: 'car/s', name: 's', vehicle: 'Car', type: '', sourceId: 'fs', home }, alternates: [{ setId: 'van/s', name: 's', vehicle: 'Van', type: '', sourceId: 'f2' }] });
  const nodes = (...rows: unknown[][]) => [['id', 'posX', 'posY', 'posZ'], { nodeWeight: 10 }, ...rows];
  const beams = (...rows: unknown[][]) => [['id1:', 'id2:'], { beamSpring: 6e6, beamDamp: 100 }, ...rows];
  const engine = (mount: string) => ({ e: { slotType: 'x_engine', nodes: nodes(['e1r', -0.1, -1, 0.5], ['e1l', 0.1, -1, 0.5]), beams: beams(['e1r', 'e1l'], ['e1r', mount], ['e1l', mount]), mainEngine: { torque: [['rpm', 'torque'], [0, 100], [6000, 200]], maxRPM: 6000, idleRPM: 800 } } });
  const sets = {
    'car/e': { parts: engine('sub1'), root: 'e', anchors: { sub1: [0.2, -1.1, 0.3] } },
    'van/e': { parts: engine('v1'), root: 'e', anchors: { v1: [0.45, -0.9, 0.4] } },
    'car/s': { parts: { s: { slotType: 'car_s', nodes: nodes(['sub1', 0.2, -1.1, 0.3]), beams: beams(['sub1', 'b0'], ['sub1', 'b1'], ['sub1', 'b2']) } }, root: 's', anchors: { b0: points[0], b1: points[1], b2: points[2] } },
    'van/s': { parts: { s: { slotType: 'van_s', nodes: nodes(['arm1', 0.3, -1.1, 0.3]), beams: beams(['arm1', 'x1']) } }, root: 's', anchors: { x1: [0.5, -1.15, 0.35] } },
  } as unknown as Parameters<typeof buildJbeamFiles>[2]['suspensions'];
  const files = buildJbeamFiles(doc, tax, { meshNames: new Map(), author: 'x', suspensions: sets });
  const part = (name: string) => (parseJbeam(files.find((f) => f.part === name)!.text).value as JbeamObject)[name] as JbeamObject;
  const ids = (name: string) => ((part(name).nodes as unknown[]) ?? []).filter(Array.isArray).map((r) => (r as string[])[0]);
  return { files, part, ids };
};

describe('another car’s parts to choose on a copied car', () => {
  it('weighs what it did without them: each reinforces the body itself', () => {
    const { part, ids } = car();
    const body = JSON.stringify(part('test_body').nodes);
    expect([...body.matchAll(/"nodeWeight":([\d.]+)/g)].every((m) => Number(m[1]) === 3.2)).toBe(true);
    expect(ids('test_E_e').some((id) => /^b\d/.test(id!))).toBe(false);
    expect(ids('test_E2_e').some((id) => /^b\d/.test(id!))).toBe(true);
  });

  it('brings the points its place held others on (the subframe the car’s own engine sits on)', () => {
    const { part, ids } = car();
    expect(JSON.stringify(part('test_E_e').beams)).toContain('f_sub1');
    expect(ids('test_E_e')).not.toContain('e_sub1');
    expect(ids('test_F2_s')).toContain('f_sub1');
    expect((part('test_F2_s').beams as unknown[]).filter((r) => Array.isArray(r) && r.includes('f_sub1')).length).toBeGreaterThanOrEqual(3);
  });
});
