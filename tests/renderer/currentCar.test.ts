import { describe, expect, it } from 'vitest';
import { isOccupant } from '../../src/ingame/ownSets';
import { beamOptions, bringOver, clearOfHubs, nodeOptions } from '../../src/ingame/currentCar';
import { gameVehicle, type GameVehicle } from '../../src/ingame/platform';
import { buildTaxonomy } from '../../src/renderer/parts/taxonomy';
import { createEmptyProject } from '../../src/shared/project/io';
import { ProjectSchema } from '../../src/shared/project/schema';
import { buildJbeamFiles } from '../../src/shared/export/jbeam';
import { parseJbeam } from '../../src/shared/jbeam/parse';
import { seated, type Seated } from '@shared/ingame/carried';

describe('the car being driven, as Lua sends it', () => {
  const car = (beams: unknown) => gameVehicle({ id: 1, model: 'm', dir: '/vehicles/m/', config: {}, jbeamFiles: {}, models: [], nodes: [], flexbodies: {}, beams } as unknown as GameVehicle)!;

  it('reads a row with a gap, which arrives as an object with numbered keys', () => {
    // A door's beam with no strength: opening the practice car stopped at "object is not iterable".
    const [plain, gap] = car([['a', 'b', 1000, 10, 5, 6, 'door', 0], { 1: 'c', 2: 'd', 3: 7500, 7: 'door', 8: 7 }]).beams;
    expect(plain![6]).toBe('door');
    const [id1, id2, spring, , strength, , part, type] = gap!;
    expect([id1, id2, spring, strength, part, type]).toEqual(['c', 'd', 7500, undefined, 'door', 7]);
  });

  it('drops rows without two nodes and takes an empty Lua table for an empty list', () => {
    expect(car([{ 3: 5 }, null, ['a', 'b']]).beams).toEqual([['a', 'b']]);
    expect(car({}).beams).toEqual([]);
  });

  it('keeps a support a support, a limiter’s bounds and a strut’s compression', () => {
    expect(beamOptions(['a', 'b', 7500, 30, false, 40000, 'door', 7, 1.0141, 25, 1, 0, 0, 'door_hinge'])).toEqual({
      beamSpring: 7500, beamDamp: 30, beamDeform: 40000, beamPrecompression: 1.0141, beamType: '|SUPPORT', beamLongBound: 25, beamShortBound: 1, beamLimitSpring: 0, beamLimitDamp: 0, breakGroup: 'door_hinge',
    });
    expect(beamOptions(['a', 'b', 0, 143, 10000, 3000, 'door', 2, 1, 0.5876, 1, 10000, 2500, false])).toMatchObject({ beamType: '|BOUNDED', beamLongBound: 0.5876, beamLimitSpring: 10000 });
    expect(beamOptions(['a', 'b', 700000, 60, 65000, 7000, 'door', 0, 1, 1, 1, false, false, false])).toEqual({ beamSpring: 700000, beamDamp: 60, beamStrength: 65000, beamDeform: 7000 });
  });
});

describe('a car copied from the game', () => {
  const tax = buildTaxonomy([], []);
  const node = (id: string, part: string, x: number, y: number, z: number, more: object = {}) => ({ id, part, pos: [x, y, z] as [number, number, number], weight: 2, ...more });
  const body = [node('f1l', 'covet_body', 0.6, -1, 0.4), node('f1r', 'covet_body', -0.6, -1, 0.4), node('f2l', 'covet_body', 0.6, 0, 0.4), node('f2r', 'covet_body', -0.6, 0, 0.4), node('f15', 'covet_body', 0, -1.9, 0.7), node('h4', 'covet_body', 0, -1.85, 0.72), node('f3l', 'covet_body', 0.6, 1.8, 0.9), node('f3r', 'covet_body', -0.6, 1.8, 0.9), node('f5', 'covet_body', 0, -1, 0.85)];
  const hood = [node('h1l', 'covet_hood', 0.55, -1, 0.9), node('h1r', 'covet_hood', -0.55, -1, 0.9), node('h3l', 'covet_hood', 0.5, -1.8, 0.75), node('h3r', 'covet_hood', -0.5, -1.8, 0.75), node('h6', 'covet_hood', 0, -1.9, 0.72), node('h7', 'covet_hood', 0, -1.85, 0.75)];
  const gate = [node('t1l', 'covet_tailgate', 0.4, 1.7, 1.3), node('t1r', 'covet_tailgate', -0.4, 1.7, 1.3), node('t2', 'covet_tailgate', 0, 2, 0.8)];
  const seat = [node('s1', 'covet_seat_FL', 0.5, -0.2, 0.4), node('s2', 'covet_seat_FL', 0.2, -0.2, 0.4), node('s3', 'covet_seat_FL', 0.5, 0.2, 0.4), node('s4', 'covet_seat_FL', 0.2, 0.2, 0.9)];
  const dummy = [node('ocpFLref', 'occupant_generic', 0.36, 0.1, 0.8), node('ocpFLhd', 'occupant_generic', 0.36, 0.1, 1.2)];
  const plain = (a: string, b: string, part: string, extra: object = {}) => [a, b, 500_000, 50, 'FLT_MAX', 9_000, part, 0, 1, 1, 1, false, false, false, extra];
  const raw = {
    id: 1, model: 'covet', dir: '/vehicles/covet/', config: {}, jbeamFiles: {}, models: [], flexbodies: {}, tree: [{ slot: 'covet_hoodhandle', part: 'covet_hoodhandle', parent: 'covet_hood', path: '/covet_hood/covet_hoodhandle/' }],
    nodes: [...body, ...hood, ...gate, ...seat, ...dummy],
    beams: [
      plain('h1l', 'h1r', 'covet_hood'), plain('h1l', 'h3l', 'covet_hood'), plain('h3l', 'h6', 'covet_hood'), plain('h6', 'h7', 'covet_hood'), plain('h3r', 'h6', 'covet_hood'), plain('h1r', 'h3r', 'covet_hood'),
      plain('h1l', 'f1l', 'covet_hood'), plain('h1l', 'f5', 'covet_hood'), plain('h1r', 'f1r', 'covet_hood'), plain('h1r', 'f5', 'covet_hood'),
      ['f15', 'h7', 0, 100, 90_000, 7_000, 'covet_hood', 2, 1.02, 1, 1, 1e6, 100, false, { longBoundRange: 0.02, breakGroupType: 1 }],
      plain('ocpFLref', 'ocpFLhd', 'occupant_generic'), plain('f1l', 'f1r', 'covet_body'), plain('t1l', 't1r', 'covet_tailgate'),
    ],
    tris: [['f1l', 'f1r', 'f2l', 'covet_body', { dragCoef: 5 }]],
    torsionbars: [{ ids: ['f1l', 'f1r', 'f2l', 'f2r'], part: 'covet_body', spring: 5000, damp: 10, strength: 'FLT_MAX' }],
    rails: [{ name: 'tailgate_hinge', part: 'covet_tailgate', links: ['f3l', 'f3r'], looped: false, capped: true, slides: [{ id: 't1l', spring: false, strength: 'FLT_MAX', tolerance: 0, fixed: true }] }],
    triggers: [{ name: 'hood', part: 'covet_hood', action: 'hoodCatch', pos: [0, -1.9, 0.7], size: [0.2, 0.1, 0] }, { name: 'handle', part: 'covet_hoodhandle', action: 'hoodCatch', pos: [0, -1.9, 0.8], size: [0.1, 0.1, 0.1] }, { name: 'bad', part: 'covet_hood', action: 'no spaces allowed', pos: [0, 0, 0], size: [1, 1, 1] }],
    latches: [
      { name: 'hoodCatchCoupler', part: 'covet_hood', id1: 'h7', id2: 'h4', strength: 10_000, push: [50, 1.5, 100, 1.5] },
      { name: 'hoodLatchCoupler', part: 'covet_hood', id1: 'f15', id2: 'h6', strength: 40_000, push: [0, 0, 0, 0] },
    ],
    paths: { covet_body: '/covet_body/covet_body', covet_hood: '/covet_body/covet_hood/covet_hood', occupant_generic: '/covet_seat_FL/seat_occupant_FL/occupant_generic' },
  };
  const copy = () => {
    const car = gameVehicle(raw as unknown as GameVehicle)!;
    const doc = createEmptyProject({ name: 'Covet', slug: 'covet_edit' }, '0.21.0');
    const inGear = new Set(Object.entries(car.paths).filter(([, p]) => isOccupant(p)).map(([k]) => k));
    const shut = bringOver(doc, tax, car, inGear, new Map(), new Map());
    return { doc, shut };
  };

  it('keeps what the game has: rails, torsion bars, endless strength, and leaves the dummies out', () => {
    const { doc, shut } = copy();
    expect(shut).toEqual([]);
    expect(doc.nodes.some((n) => n.id.startsWith('ocp'))).toBe(false);
    expect(doc.nodes.every((n) => n.asInGame)).toBe(true);
    expect(doc.beams.find((b) => b.id1 === 'h1l' && b.id2 === 'h1r')!.options).toMatchObject({ beamStrength: 'FLT_MAX' });
    expect(doc.beams.find((b) => b.id1 === 'f15' && b.id2 === 'h7')!.options).toMatchObject({ longBoundRange: 0.02, breakGroupType: 1 });
    expect(doc.systems!.map((s) => [s.label, Object.keys(s.sections)])).toEqual([['Torsion bars', ['torsionbars']], ['Rails', ['rails', 'slidenodes']]]);
    expect(doc.triggers).toMatchObject([{ id: 'hood', action: 'hoodCatch', size: [0.2, 0.1, 0.01] }, { id: 'handle', action: 'hoodCatch' }]);
    // The handle's on the hood, though it has no nodes of its own.
    expect(doc.triggers![1]!.partId).toBe(doc.triggers![0]!.partId);
    expect(() => ProjectSchema.parse(JSON.parse(JSON.stringify(doc)))).not.toThrow();
  });

  it('a hood keeps both its latches, each let go on its own', () => {
    const { doc } = copy();
    const [hinge] = doc.hinges;
    expect(hinge!.latchNodes).toEqual(['f15', 'h6']);
    expect(hinge!.push).toEqual([0, 0, 0, 0]);
    expect(hinge!.moreLatches).toEqual([{ name: 'hoodCatchCoupler', nodes: ['h7', 'h4'], strength: 10_000, push: [50, 1.5, 100, 1.5] }]);
  });

  it('writes all of it to the mod', () => {
    const { doc } = copy();
    const files = new Map(buildJbeamFiles(doc, tax.classifier, { meshNames: new Map(), author: 'me' }).map((f) => [f.part, (parseJbeam(f.text).value as unknown as Record<string, Record<string, unknown>>)[f.part]!]));
    const at = (name: string) => files.get(doc.parts.find((p) => p.displayName === name)!.name)!;
    const lid = at('covet_hood');
    expect(lid.controller).toContainEqual(['advancedCouplerControl', { name: 'hoodCatchCoupler' }]);
    expect(lid.hoodLatchCoupler).toMatchObject({ openForceMagnitude: 0, detachSoundEvent: 'event:>Vehicle>Latches>Hood>modern_01_open_lever' });
    expect(lid.hoodCatchCoupler).toMatchObject({ openForceMagnitude: 50, closeForceMagnitude: 100, detachSoundEvent: 'event:>Vehicle>Latches>Hood>modern_01_open_hood' });
    expect(lid.actionsEnabled).toEqual([['id'], ['hoodRelease'], ['hoodCatch']]);
    expect(at('covet_tailgate').rails).toEqual({ tailgate_hinge: { 'links:': ['f3l', 'f3r'], looped: false, capped: true } });
    expect(at('covet_tailgate').slidenodes).toContainEqual(['t1l', 'tailgate_hinge', true, true, 0, 4_300_000, 'FLT_MAX', 'FLT_MAX']);
    expect(at('covet_body').torsionbars).toContainEqual(['f1l', 'f1r', 'f2l', 'f2r', expect.objectContaining({ spring: 5000, strength: 'FLT_MAX' })]);
  });

  it('brings what else its parts say, with a ram as a ram, and drops what hangs on nodes that stayed behind', () => {
    const car = gameVehicle({ ...raw, beams: [...raw.beams, ['h1l', 'h7', 5000, 10, false, false, 'covet_hood', 6]] } as unknown as GameVehicle)!;
    const doc = createEmptyProject({ name: 'Covet', slug: 'covet_edit' }, '0.21.0');
    const props = [['func', 'mesh', 'idRef:', 'idX:', 'idY:'], ['lowbeam', 'SPOTLIGHT', 'h1l', 'h1r', 'h7'], ['rpm', 'SPOTLIGHT', 'h1l', 'h1r', 'gone']];
    bringOver(doc, tax, car, new Set(), new Map(), new Map(), [{ part: 'covet_hood', sections: { props, hydros: [['id1:', 'id2:'], ['h1l', 'h7', { inputSource: 'popup' }]], glowMap: { lamp: { on: 'lamp_on' } } } }]);
    expect(doc.beams.some((b) => b.id1 === 'h1l' && b.id2 === 'h7')).toBe(false);
    const files = new Map(buildJbeamFiles(doc, tax.classifier, { meshNames: new Map(), author: 'me' }).map((f) => [f.part, (parseJbeam(f.text).value as unknown as Record<string, Record<string, unknown>>)[f.part]!]));
    const lid = files.get(doc.parts.find((p) => p.displayName === 'covet_hood')!.name)!;
    expect(lid.props).toEqual(props.slice(0, 2));
    expect(lid.hydros).toEqual([['id1:', 'id2:'], ['h1l', 'h7', { inputSource: 'popup' }]]);
    expect(lid.glowMap).toEqual({ lamp: { on: 'lamp_on' } });
  });

  it('seats who the game seats, where it does: the driver on the right, two on a bench', () => {
    const car = gameVehicle(raw as unknown as GameVehicle)!;
    const doc = createEmptyProject({ name: 'Covet', slug: 'covet_edit' }, '0.21.0');
    const row = (id: string, driver: string | null): Seated => seated('covet_body', `seat_occupant_${id}`, { nodeMove: { x: -0.3, y: 0.1, z: 0.4 }, nodeRotate1: { x: -18, y: 0, z: 0 }, variables: { $seatID: id, $occupant_attachnodeFL: 'f1l', ...(driver ? { $isDriver: driver } : {}) } })!;
    bringOver(doc, tax, car, new Set(), new Map(), new Map(), [], [row('FR', 'RHD'), row('RL', null)]);
    const build = () => buildJbeamFiles(doc, tax.classifier, { meshNames: new Map(), author: 'me' }).map((f) => f.text).join('');
    const rows = () => [...build().matchAll(/\["(seat_occupant_\w+)".*/g)].map((m) => [m[1], /nodeMove":(\{[^}]*\})/.exec(m[0])?.[1], /isDriver":"(\w+)/.exec(m[0])?.[1]]);
    expect(rows()).toEqual([['seat_occupant_FR', '{"x":-0.3, "y":0.1, "z":0.4}', 'RHD'], ['seat_occupant_RL', '{"x":-0.3, "y":0.1, "z":0.4}', undefined]]);
    // Without a node they hang from, one is seated by the seat's shape, still the driver.
    for (const o of doc.parts.find((p) => p.occupants)!.occupants!) o.vars.$occupant_attachnodeFL = 'gone';
    expect(rows().map((r) => [r[0], r[2]])).toEqual([['seat_occupant_FR', 'RHD']]);
  });

  it('reads a node’s own settings and drops a material it doesn’t know', () => {
    expect(nodeOptions({ id: 'a', pos: null, collision: false, selfCollision: true, more: { nodeMaterial: 4, frictionCoef: 0.9 } })).toEqual({ options: { collision: false, selfCollision: true, nodeMaterial: '|NM_RUBBER', frictionCoef: 0.9 } });
    expect(nodeOptions({ id: 'a', pos: null, more: { nodeMaterial: 99 } })).toEqual({});
  });
});

describe('a truck with a fifth wheel', () => {
  it('renames its nodes that are called what wheel hubs are, everywhere they are used, and leaves the hubs alone', () => {
    const truck = gameVehicle({
      id: 1, model: 't', dir: '/vehicles/t/', config: {}, jbeamFiles: {}, models: [], latches: [], flexbodies: [{ mesh: 'plate', nodes: ['fw1l'] }],
      nodes: [['fw1l', 'fifthwheel'], ['fw13r', 'fifthwheel'], ['f1', 'frame'], ['rw1rr', 'hubs']].map(([id, part]) => ({ id, part, pos: [0, 0, 1] })),
      beams: [['fw1l', 'f1', 1], ['rw1rr', 'f1', 1]], tris: [['fw1l', 'fw13r', 'f1', 'fifthwheel']],
      torsionbars: [{ ids: ['fw1l', 'f1', 'fw13r', 'f1'], spring: 1, damp: 1 }], rails: [{ name: 'r', links: ['fw1l', 'f1'], slides: [{ id: 'fw13r' }] }],
    } as unknown as GameVehicle)!;
    const car = clearOfHubs(truck, new Set(['hubs']));
    expect(car.nodes.map((n) => n.id)).toEqual(['own_fw1l', 'own_fw13r', 'f1', 'rw1rr']);
    expect(car.beams.map((b) => b.slice(0, 3))).toEqual([['own_fw1l', 'f1', 1], ['rw1rr', 'f1', 1]]);
    expect(car.tris[0]!.slice(0, 4)).toEqual(['own_fw1l', 'own_fw13r', 'f1', 'fifthwheel']);
    expect(car.torsionbars[0]!.ids).toEqual(['own_fw1l', 'f1', 'own_fw13r', 'f1']);
    expect([car.rails[0]!.links, car.rails[0]!.slides[0]!.id, car.flexbodies[0]!.nodes]).toEqual([['own_fw1l', 'f1'], 'own_fw13r', ['own_fw1l']]);
  });
});
