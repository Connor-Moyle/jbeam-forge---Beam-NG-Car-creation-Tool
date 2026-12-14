import { beforeAll, describe, expect, it } from 'vitest';
import shipped from '../../src/shared/taxonomy/taxonomy.json';
import { TaxonomyFileSchema } from '../../src/shared/taxonomy/schema';
import { Classifier } from '../../src/shared/taxonomy/classify';
import { createEmptyProject } from '../../src/shared/project/io';
import { createPart } from '../../src/shared/parts/ops';
import type { ProxyMesh } from '../../src/shared/proxy/mesh';
import { meshoptReady } from '../../src/shared/proxy/shapes';
import { generateStructure } from '../../src/shared/proxy/generate';
import { buildJbeamFiles } from '../../src/shared/export/jbeam';
import { parseJbeam } from '../../src/shared/jbeam/parse';
import { dist, edgeHinge, guessHinge, hingeEdge, limiterBound, rotateAbout } from '../../src/shared/hinges/geometry';
import { HINGE_DEFAULTS, hingeAction, HingeSchema, type Hinge, openingOf, ownOpenings } from '../../src/shared/hinges/schema';
import { checkStrap, closingPush, openingMove, openingPush, pushesOpen, strutPlaces, strutValues, weightMoment } from '../../src/shared/hinges/struts';
import { beamPhysics } from '../../src/shared/proxy/beamValues';
import { buildHinge } from '../../src/shared/hinges/build';
import { buildSimModel } from '../../src/shared/sim/model';
import { hingeSwing, hingeYank } from '../../src/shared/sim/scenarios';

const tax = new Classifier(TaxonomyFileSchema.parse(shipped).entries);

/** Closed box shell (x∈[x0,x1], y∈[y0,y1], z∈[z0,z1]), n×n per face. */
function box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, n = 3): ProxyMesh {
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
  const W = x1 - x0;
  const L = y1 - y0;
  const H = z1 - z0;
  face([x0, y0, z0], [0, L, 0], [W, 0, 0]);
  face([x0, y0, z1], [W, 0, 0], [0, L, 0]);
  face([x0, y0, z0], [W, 0, 0], [0, 0, H]);
  face([x0, y1, z0], [0, 0, H], [W, 0, 0]);
  face([x0, y0, z0], [0, 0, H], [0, L, 0]);
  face([x1, y0, z0], [0, L, 0], [0, 0, H]);
  return { positions: new Float32Array(p), index: new Uint32Array(idx) };
}

beforeAll(async () => {
  await meshoptReady;
});

describe('hinge geometry', () => {
  it('rotates about a line (right-hand rule)', () => {
    const p = rotateAbout([1, 0, 0], [0, 0, 0], [0, 0, 1], 90);
    expect(p.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0, 1, 0]);
  });

  it('moves the hinge to a chosen edge and names the edge a line sits on', () => {
    // A bonnet: 1.4 m wide (x), 1 m long (y ∈ [−2, −1]), flat, nodes at its corners and edge middles.
    const bonnet: [number, number, number][] = [];
    for (const x of [-0.7, 0, 0.7]) for (const y of [-2, -1.5, -1]) bonnet.push([x, y, 1]);
    const body: [number, number, number][] = [[0, 0, 0.5]];
    const rear = guessHinge('hood', bonnet, body);
    expect(hingeEdge(rear.axis, bonnet)).toBe('rear');
    const front = edgeHinge('front', bonnet, body);
    expect(front.axis.map((p) => p[1])).toEqual([-2, -2]);
    expect(front.axis.map((p) => p[0]).sort()).toEqual([-0.7, 0.7]); // across the bonnet, not along it
    expect(front.latch).toEqual([0, -1, 1]); // the opposite edge, centred
    expect(hingeEdge(front.axis, bonnet)).toBe('front');
    const side = edgeHinge('left', bonnet, body);
    expect(side.axis.map((p) => p[0])).toEqual([0.7, 0.7]);
    expect(hingeEdge([[0, -1.5, 1], [0.7, -1.5, 1]], bonnet)).toBeNull(); // across the middle: no edge
  });

  it('hinges a sunroof along its front edge, and never puts both hinge points on one node', () => {
    const roof: [number, number, number][] = [];
    for (const x of [-0.4, 0, 0.4]) for (const y of [-0.6, -0.3, 0]) roof.push([x, y, 1.4]);
    const g = guessHinge('sunroof', roof, [[0, 0, 0.5]]);
    expect(g.axis.map((p) => p[1])).toEqual([-0.6, -0.6]);
    expect(g.axis.map((p) => p[0]).sort()).toEqual([-0.4, 0.4]);
    expect(g.latch?.[1]).toBe(0);
    // A flat panel of a kind with no rule of its own (the door rule): still two distinct hinge points.
    const flat = guessHinge('fuel_door', roof, [[0, 0, 0.5]]);
    expect(Math.hypot(...flat.axis[0].map((v, i) => v - flat.axis[1][i]!))).toBeGreaterThan(0.1);
  });

  it('sizes the limiter bound from the opening angle', () => {
    // Far edge 1 m from a vertical axis, anchored on the axis: length never changes → minimal bound.
    expect(limiterBound([0, 1, 0], [0, 0, 0], [[0, 0, 0], [0, 0, 1]], 70)).toBeCloseTo(0.01);
    // Anchored 0.2 m behind the axis on the same side: opening stretches it.
    const b = limiterBound([0, 1, 0], [0, 0.2, 0], [[0, 0, 0], [0, 0, 1]], 70);
    expect(b).toBeGreaterThan(0.1);
  });

  it('guesses a left front door: hinge on its front edge, swinging outwards, latch at the back', () => {
    const door = [[0.9, -1, 0.3], [0.9, -1, 0.8], [0.9, 0, 0.3], [0.9, 0, 0.8], [0.9, -0.5, 0.55], [0.85, -0.9, 1.2], [0.85, -0.1, 1.2]] as [number, number, number][];
    const body = [[0, 0, 0.5], [0.8, -1, 0.5], [-0.8, 0, 0.5]] as [number, number, number][];
    const g = guessHinge('door', door, body);
    expect(g.axis[0][1]).toBe(-1);
    expect(g.axis[1][1]).toBe(-1);
    expect(g.axis[1][2]).toBeGreaterThan(g.axis[0][2]); // bottom → top
    expect(g.latch?.[1]).toBe(0);
    // Opening moves the rear edge outwards (+X on the left).
    const opened = rotateAbout([0.9, 0, 0.55], g.axis[0], g.axis[1], 30 * g.direction);
    expect(opened[0]).toBeGreaterThan(0.9);
    expect(g.handles.map((h) => h.inside)).toEqual([false, true]);
  });

  it('stands a door’s hinge upright at its skin, though its front edge leans in with the glass', () => {
    const door = [[0.8, -0.92, 0.3], [0.74, -0.94, 0.6], [0.62, -0.93, 0.88], [0.6, -0.5, 1.3], [0.78, 0.37, 0.3], [0.78, 0.37, 0.75], [0.54, 0.37, 1.31]] as [number, number, number][];
    const g = guessHinge('door', door, [[0, 0, 0.5]]);
    expect(g.axis[0].slice(0, 2)).toEqual(g.axis[1].slice(0, 2));
    expect(g.axis[0][0]).toBe(0.8);
    const right = guessHinge('door', door.map(([x, y, z]) => [-x, y, z]), [[0, 0, 0.5]]);
    expect(right.axis[0][0]).toBe(-0.8);
  });

  it('a door whose front edge has nodes only near the top still gets an upright hinge of a fair length', () => {
    // The practice car's door in rows: the only two nodes at its front edge, 8 cm apart and askew.
    const door: [number, number, number][] = [[0.7145, -0.9353, 0.8313], [0.6528, -0.9282, 0.8784], [0.78, -0.6, 0.35], [0.78, -0.1, 0.35], [0.78, 0.35, 0.35], [0.78, 0.35, 0.8], [0.55, 0.3, 1.3], [0.56, -0.3, 1.3]];
    const { axis } = guessHinge('door', door, [[0, 0, 0.5]]);
    expect(axis[0][0]).toBeCloseTo(axis[1][0], 6);
    expect(axis[0][1]).toBeCloseTo(axis[1][1], 6);
    expect(Math.abs(axis[1][2] - axis[0][2])).toBeGreaterThan(0.3);
  });

  it('maps parts to the game’s own input actions', () => {
    expect(hingeAction('door', 'FL')).toEqual({ action: 'door_FL', coupler: 'door_FL_coupler' });
    expect(hingeAction('trunk', null)).toEqual({ action: 'trunk', coupler: 'trunkCoupler' });
    expect(hingeAction('hood', null).action).toBe('hoodRelease');
    // A game car's catch: one every car has goes by its key, any other by its own name.
    expect(openingOf('hoodLatchCoupler', 'hoodRelease')).toEqual({ action: 'hoodRelease' });
    expect(openingOf('trunkCoupler', 'hoodRelease')).toEqual({ action: 'trunk' });
    expect(openingOf('door_L_coupler', 'door_FL')).toEqual({ action: 'door_FL' });
    expect(openingOf('door_L_coupler', 'roof_L')).toEqual({ action: 'door_L' });
    expect(openingOf('hoodLatchL', 'hoodRelease')).toEqual({ action: 'hoodLatchL', coupler: 'hoodLatchL' });
    expect(ownOpenings([{ action: 'door_FL' }, { action: 'hoodLatchL', coupler: 'hoodLatchL' }])).toEqual([{ action: 'hoodLatchL', coupler: 'hoodLatchL' }]);
  });
});

describe('hinged parts in generation and export', () => {
  function carWithDoor(hinged: boolean) {
    const doc = createEmptyProject({ name: 'T', slug: 't' }, '0', new Date('2026-01-01T00:00:00Z'));
    const body = createPart(doc, tax, { taxonomyId: 'body' });
    const door = createPart(doc, tax, { taxonomyId: 'door', position: 'FL', parentPartId: body.id });
    const geometries = [
      { partId: body.id, mesh: box(-0.85, 0.85, -2, 2, 0.2, 1.4, 6) },
      { partId: door.id, mesh: box(0.86, 0.92, -1, 0, 0.3, 1.0, 3) },
    ];
    generateStructure(doc, tax, geometries);
    if (hinged) {
      const partNodes = doc.nodes.filter((n) => n.partId === door.id).map((n) => n.pos);
      const g = guessHinge('door', partNodes, doc.nodes.filter((n) => n.partId === body.id).map((n) => n.pos));
      const hinge: Hinge = HingeSchema.parse({ id: 'h1', partId: door.id, ...g, openAngle: 70, action: 'door_FL', ...HINGE_DEFAULTS });
      doc.hinges.push(hinge);
      generateStructure(doc, tax, geometries); // regenerating builds the hinge in
    }
    return { doc, door };
  }

  it('swaps the temporary bolts for a hinge, limiter, latch and seals', () => {
    const { doc, door } = carWithDoor(true);
    const kinds = new Set(doc.beams.filter((b) => b.partId === door.id).map((b) => b.kind));
    expect(kinds.has('attach')).toBe(false);
    for (const k of ['hinge', 'mount', 'limit']) expect(kinds.has(k as never), k).toBe(true);
    const ids = new Set(doc.nodes.map((n) => n.id));
    expect(ids.size).toBe(doc.nodes.length);
    for (const b of doc.beams) expect(ids.has(b.id1) && ids.has(b.id2), `${b.id1}-${b.id2}`).toBe(true);
    // Only the hinge nodes tie the door to the body (plus the latch in game), so it can swing.
    const bodyIds = new Set(doc.nodes.filter((n) => n.partId !== door.id).map((n) => n.id));
    const doorIds = new Set(doc.nodes.filter((n) => n.partId === door.id).map((n) => n.id));
    const rigidToBody = doc.beams.filter((b) => b.partId === door.id && b.kind !== 'support' && b.kind !== 'limit' && b.kind !== 'popopen' && (bodyIds.has(b.id1) || bodyIds.has(b.id2)));
    for (const b of rigidToBody) {
      const doorEnd = doorIds.has(b.id1) ? b.id1 : b.id2;
      expect(/h1$|h2$|lb$/.test(doorEnd), `${b.kind} ${b.id1}-${b.id2}`).toBe(true);
    }
  });

  it('exports the stock door wiring: coupler controller, bounded limiter, supports, triggers and action', () => {
    const { doc, door } = carWithDoor(true);
    const file = buildJbeamFiles(doc, tax, { meshNames: new Map(), author: 'me' }).find((f) => f.part === door.name)!;
    const json = parseJbeam(file.text).value as Record<string, Record<string, unknown>>;
    const partJson = json[door.name]!;
    expect(partJson.controller).toEqual([['fileName'], ['advancedCouplerControl', { name: 'door_FL_coupler' }]]);
    const coupler = partJson.door_FL_coupler as { couplerNodes: unknown[][]; groupType: string };
    expect(coupler.groupType).toBe('autoCoupling');
    expect(coupler.couplerNodes[1]![2]).toBe(35_000);
    expect(partJson.actionsEnabled).toEqual([['id'], ['door_FL']]);
    expect((partJson.triggerEventLinks2 as unknown[][]).slice(1)).toEqual([
      ['door_FL', 'action0', 'door_FL'],
      ['door_FL_int', 'action0', 'door_FL'],
    ]);
    expect(file.text).toContain('"beamType":"|BOUNDED"');
    expect(file.text).toContain('"beamType":"|SUPPORT"');
    expect(file.text).toMatch(/"beamLongBound":\d/);
  });

  it('the pull that shuts it is sized against struts as they are set, not the ones that would be fitted', () => {
    const { doc, door } = carWithDoor(true);
    const pop = doc.beams.find((b) => b.partId === door.id && b.kind === 'popopen')!;
    const pull = (options?: Record<string, number>) => {
      const beams = [...doc.beams, { id1: pop.id2, id2: pop.id1, partId: door.id, kind: 'strut' as const, ...(options ? { options } : {}) }];
      const text = JSON.stringify(buildJbeamFiles({ ...doc, beams }, tax, { meshNames: new Map(), author: 'me' }));
      return Number(/closeForceMagnitude[^0-9]+([0-9.]+)/.exec(text)?.[1]);
    };
    expect(pull({ beamSpring: 20_000, beamPrecompression: 4 })).toBeGreaterThan(pull() * 1.5);
  });

  it('an unhinged door keeps its temporary bolts and no controller', () => {
    const { doc, door } = carWithDoor(false);
    expect(doc.beams.some((b) => b.partId === door.id && b.kind === 'attach')).toBe(true);
    const file = buildJbeamFiles(doc, tax, { meshNames: new Map(), author: 'me' }).find((f) => f.part === door.name)!;
    expect(file.text).not.toContain('advancedCouplerControl');
  });

  it('swings open to its stop and closes again in the sandbox, and tears off at the hinges when wrenched', () => {
    const { doc, door } = carWithDoor(true);
    const model = buildSimModel(doc, tax);
    // The limiter is a bounded beam and the seals push only, as exported.
    const own = doc.beams.map((b, i) => [b, i] as const).filter(([b]) => b.partId === door.id);
    const limit = own.find(([b]) => b.kind === 'limit')!;
    expect(model.beamType[doc.beams.filter((b) => model.nodeIds.includes(b.id1) && model.nodeIds.includes(b.id2)).indexOf(limit[0])]).toBe(2);
    const hinge = doc.hinges[0]!;
    const swing = hingeSwing(model, hinge);
    expect(swing.diverged).toBeNull();
    const opened = Number(/Opened to (\d+)°/.exec(swing.summary[0]!)?.[1]);
    expect(swing.summary[0]).toMatch(/Opened to/);
    expect(opened).toBeGreaterThan(hinge.openAngle * 0.5);
    expect(opened).toBeLessThan(hinge.openAngle + 20);
    const yanked = hingeYank(model, hinge);
    expect(yanked.summary[0]).toMatch(/Tore off at the hinges/);
  });
});

describe('opening the right way', () => {
  type P = [number, number, number];
  const n = (id: string, partId: string, pos: P, weight = 1) => ({ id, partId, pos, weight });
  const base = { id: 'h', handles: [], action: 'door_FL', ...HINGE_DEFAULTS };

  it('a door whose nearest node is inboard of its latch is still pushed outwards, and no seal is in its way', () => {
    // The practice car's left door in the game: its pop-open beam ran to an inboard node and shoved it into the car.
    const door = [n('a', 'd', [0.8, -0.9, 0.3]), n('b', 'd', [0.8, -0.9, 0.9]), n('in', 'd', [0.65, 0.37, 0.81]), n('skin', 'd', [0.82, 0.3, 0.6]), n('in2', 'd', [0.66, 0.3, 0.74]), n('top', 'd', [0.54, 0.37, 1.31])];
    const body = [n('p1', 'b', [0.7, -1, 0.3]), n('p2', 'b', [0.7, -1, 0.9]), n('jamb', 'b', [0.74, 0.47, 0.81]), n('out', 'b', [0.88, 0.32, 0.62]), n('floor', 'b', [0.3, 0.4, 0.2]), n('far', 'b', [0.2, -0.5, 1])];
    const hinge: Hinge = { ...base, partId: 'd', axis: [[0.8, -0.95, 0.3], [0.8, -0.95, 0.9]], direction: 1, openAngle: 70, latch: [0.77, 0.34, 0.75] };
    hinge.direction = openingMove([0.77, 0.34, 0.75], hinge)[0] > 0 ? 1 : -1;
    const built = buildHinge({ nodes: [...door, ...body], beams: [] }, hinge, door, body, 'd');
    const at = new Map([...door, ...body, ...built.nodes].map((x) => [x.id, x.pos]));
    const pop = built.beams.find((b) => b.kind === 'popopen')!;
    expect(pushesOpen(at.get(pop.id1)!, at.get(pop.id2)!, hinge)).toBeGreaterThan(0.3);
    for (const s of built.beams.filter((b) => b.kind === 'support')) expect(pushesOpen(at.get(s.id2)!, at.get(s.id1)!, hinge), `${s.id1}-${s.id2}`).toBeGreaterThan(0.3);
    expect(built.beams.some((b) => b.kind === 'strut')).toBe(false); // a door has none
  });

  it('a door’s check strap uses up the latch’s push as it comes fully open, and a lid has none', () => {
    const door: Hinge = { ...base, partId: 'd', axis: [[0.75, -0.9, 0.3], [0.75, -0.9, 0.9]], direction: 1, openAngle: 70, latch: [0.75, 0.35, 0.7] };
    door.direction = openingMove(door.latch!, door)[0] > 0 ? 1 : -1;
    const push = { force: 50, seconds: 0.45 };
    const [part, body] = [[0.75, -0.4, 0.6], [0.6, -0.8, 0.6]] as [P, P];
    const c = checkStrap(door, part, body, push);
    // Swing it: a 30 kg door 1.25 m long, pushed at its latch and slowed only by the strap.
    const inertia = (30 * 1.25 ** 2) / 3;
    const length = (deg: number) => dist(rotateAbout(part, door.axis[0], door.axis[1], deg * door.direction), body);
    let [angle, speed] = [0, 0];
    const dt = 0.001;
    for (let t = 0; t < 6; t += dt) {
      const deg = (angle * 180) / Math.PI;
      const grip = (length(deg + 0.5) - length(deg - 0.5)) / (Math.PI / 180);
      speed += (((t < push.seconds ? push.force * 1.25 : 0) - c * grip * grip * speed) / inertia) * dt;
      angle += speed * dt;
    }
    expect((angle * 180) / Math.PI).toBeGreaterThan(55);
    expect((angle * 180) / Math.PI).toBeLessThan(90); // the stop is at 70
    expect(checkStrap(lid, part, body, push)).toBe(0);
  });

  it('a lid is pulled shut harder than its struts hold it up, a door gently, and both until they latch', () => {
    const at = new Map([...hood, ...shell].map((x) => [x.id, x.pos]));
    const places = strutPlaces(lid, hood, shell).map(([p, b]) => ({ part: at.get(p)!, body: at.get(b)! }));
    const struts = places.map((s) => ({ ...s, ...strutValues(lid, hood, s.part, s.body, 2) }));
    const pair = { part: [0, -2, 0.9] as P, body: [0, -1.9, 0.6] as P };
    const held = closingPush(lid, hood, pair, struts);
    expect(held.force).toBeGreaterThan(closingPush(lid, hood, pair, []).force); // the struts need beating
    expect(held.force).toBeLessThan(1500);
    expect(held.seconds).toBe(3);
    const door: Hinge = { ...lid, axis: [[0.8, -1, 0.3], [0.8, -1, 0.9]] };
    expect(closingPush(door, hood, pair, []).force).toBe(60);
  });

  it('the pop-open beam’s own drag is far below the latch’s push', () => {
    expect(beamPhysics('popopen', 'panel_metal', 'bolted', 'door').beamDamp * 0.3).toBeLessThan(50 / 4); // at 0.3 m/s
  });

  const hood = [-0.6, 0, 0.6].flatMap((x, i) => [0, 1, 2, 3, 4].map((j) => n(`h${i}${j}`, 'h', [x, -1 - j * 0.25, 0.9], 1.2)));
  const shell = [-0.7, 0.7].flatMap((x, i) => [0, 1, 2, 3, 4].map((j) => n(`b${i}${j}`, 'b', [x, -0.9 - j * 0.25, 0.6])));
  const lid: Hinge = { ...base, partId: 'h', action: 'hoodRelease', axis: [[-0.6, -1, 0.9], [0.6, -1, 0.9]], direction: -1, openAngle: 70, latch: [0, -2, 0.9] };

  it('a lid gets a strut each side that outweighs it when open, and not when shut', () => {
    expect(openingMove([0, -2, 0.9], lid)[2]).toBeGreaterThan(0); // it lifts
    const places = strutPlaces(lid, hood, shell);
    expect(places).toHaveLength(2);
    const pos = new Map([...hood, ...shell].map((x) => [x.id, x.pos]));
    const turning = (deg: number) =>
      places.reduce((sum, [p, b]) => {
        const v = strutValues(lid, hood, pos.get(p)!, pos.get(b)!, 2);
        expect(v.precompression).toBeGreaterThan(1);
        const len = (d: number) => Math.hypot(...rotateAbout(pos.get(p)!, lid.axis[0], lid.axis[1], -d).map((c, k) => c - pos.get(b)![k]!));
        return sum + v.spring * (v.precompression * len(0) - len(deg)) * ((len(deg + 0.5) - len(deg - 0.5)) / (Math.PI / 180));
      }, 0);
    expect(turning(69)).toBeGreaterThan(weightMoment(hood, lid, 69) * 1.3);
    const built = buildHinge({ nodes: [...hood, ...shell], beams: [] }, lid, hood, shell, 'h');
    expect(built.beams.filter((b) => b.kind === 'strut')).toHaveLength(2);
    expect(buildHinge({ nodes: [...hood, ...shell], beams: [] }, { ...lid, holdOpen: false }, hood, shell, 'h').beams.some((b) => b.kind === 'strut')).toBe(false);
  });

  it('the opening push lifts a lid, without throwing it, and a door gets 50 N', () => {
    const push = openingPush(lid, hood);
    const turning = push.force * 1; // the latch is 1 m from the hinge
    expect(turning).toBeGreaterThan(weightMoment(hood, lid) * 1.3);
    expect(turning).toBeLessThan(weightMoment(hood, lid) * 1.8);
    expect(openingPush({ ...lid, axis: [[0.8, -1, 0.3], [0.8, -1, 0.9]] }, hood).force).toBe(50);
  });
});

describe('finding a hinged part’s latch', () => {
  it('finds it when its node names were numbered (the second front door: dflt2, dflb2)', async () => {
    const { hingeIds } = await import('../../src/shared/hinges/build');
    const doc = {
      nodes: [
        { id: 'dflt', partId: 'door_FL', pos: [0, 0, 0] as [number, number, number], weight: 1 },
        { id: 'dflb', partId: 'door_FL', pos: [0, 0, 0] as [number, number, number], weight: 1 },
        { id: 'dflt2', partId: 'door_FR', pos: [0, 0, 0] as [number, number, number], weight: 1 },
        { id: 'dflb2', partId: 'door_FR', pos: [0, 0, 0] as [number, number, number], weight: 1 },
      ],
      beams: [],
    };
    expect(hingeIds(doc, 'door_FR')).toMatchObject({ latchPart: 'dflt2', latchBody: 'dflb2' });
    expect(hingeIds(doc, 'door_FL')).toMatchObject({ latchPart: 'dflt', latchBody: 'dflb' });
  });
});

describe('detailed hinge editor', () => {
  it('turning the hinge line keeps its middle and length', async () => {
    const { turnAxis } = await import('../../src/shared/hinges/geometry');
    const axis: [[number, number, number], [number, number, number]] = [
      [0.9, -1, 0.4],
      [0.9, -1, 1.0],
    ];
    const t = turnAxis(axis, [1, 0, 0], 10);
    const mid = (a: readonly number[], b: readonly number[]) => a.map((v, i) => (v + b[i]!) / 2);
    expect(mid(t[0], t[1])[2]).toBeCloseTo(0.7, 6);
    expect(Math.hypot(...t[1].map((v, i) => v - t[0][i]!))).toBeCloseTo(0.6, 6);
    // Tilted forward about the left-right line: the top end moved along Y.
    expect(Math.abs(t[1][1] - axis[1][1])).toBeGreaterThan(0.04);
  });

  it('the stop and pop-open values reach the beams, stock when unset', async () => {
    const { beamPhysics, HINGE_STOP_DEFAULTS } = await import('../../src/shared/proxy/beamValues');
    const base = { stiffness: 1e6, damping: 70, strength: 7e4 };
    expect(beamPhysics('limit', 'panel_metal', 'bolted', 'p', base).limitSpring).toBe(HINGE_STOP_DEFAULTS.stopSpring);
    expect(beamPhysics('limit', 'panel_metal', 'bolted', 'p', { ...base, stopSpring: 25_000, stopDamp: 900 })).toMatchObject({ limitSpring: 25_000, limitDamp: 900 });
    expect(beamPhysics('popopen', 'panel_metal', 'bolted', 'p', { ...base, popForce: 3_000 }).beamSpring).toBe(3_000);
  });
});
