import type { JbeamObject } from '@shared/jbeam/parse';
import { describe, expect, it } from 'vitest';
import { addCoupler, changeCoupler, couplerProblem, couplersOf, openTags, removeCoupler } from '@shared/systems/couplers';
import { carriedSections, carSlots, seated, slotVariables, tunedSections, tuningOf, engineGroups, openValues, withValues, withoutLatches } from '@shared/ingame/carried';
import { movedMeshes, nameInModel, withExportedMeshes } from '@shared/systems/meshes';
import { isGrid, readValue } from '@shared/systems/readValue';
import { devicesIn, settingsFor, start, starters, systemProblems } from '@shared/systems/catalogue';
import { SystemSchema } from '@shared/systems/schema';
import { basesFirst, mergeSection, nodesOfSystem, overrideParts, withoutUsed, presentSections, renameInSections, rowsOf, tableOf } from '@shared/systems/sections';
import { deleteNodes, renameNode } from '@shared/structure/edit';
import type { Project, StructNode } from '@shared/project/schema';

const nodes = (): StructNode[] => ['a', 'b', 'c'].map((id, i) => ({ id, partId: 'p', pos: [i * 0.1, 0, 0], weight: 1 }));
const bars = { torsionbars: [['id1:', 'id2:', 'id3:', 'id4:'], { spring: 5 }, ['a', 'b', 'c', 'd'], ['a', 'b', 'b', 'c', { damp: 1 }]] };

describe('couplers', () => {
  it('are made between two nodes, changed and taken away, leaving the nodes as they were', () => {
    const doc = { nodes: nodes() };
    expect(couplerProblem(doc, ['a', 'zz'])).toContain('no longer');
    addCoupler(doc, ['a', 'b']);
    expect(couplersOf(doc)).toMatchObject([{ node: 'a', holds: ['b'], kind: 'locked', strength: null, startRadius: 0.11 }]);
    expect(doc.nodes[0]!.options).toMatchObject({ couplerLock: true, couplerStrength: 'FLT_MAX' });
    expect(couplerProblem(doc, ['a', 'c'])).toContain('already');
    changeCoupler(doc, 'a', { tag: 'light', strength: 290_000, kind: 'welded', holds: ['b', 'c'], breakGroup: 'lamp' });
    expect(couplersOf(doc)).toMatchObject([{ tag: 'light', holds: ['b', 'c'], kind: 'welded', strength: 290_000, breakGroup: 'lamp' }]);
    expect(doc.nodes[0]!.options!.couplerLock).toBeUndefined();
    removeCoupler(doc, 'a');
    expect(doc.nodes).toEqual(nodes());
  });

  it('keep the tag while another coupler holds the same node, and know a hitch for another vehicle', () => {
    const doc = { nodes: nodes() };
    addCoupler(doc, ['a', 'b']);
    addCoupler(doc, ['c', 'b']);
    expect(couplersOf(doc).map((c) => c.holds)).toEqual([['b'], ['b']]);
    removeCoupler(doc, 'a');
    expect(couplersOf(doc)).toMatchObject([{ node: 'c', holds: ['b'] }]);
    removeCoupler(doc, 'c');
    addCoupler(doc, ['a']);
    expect(couplersOf(doc)).toMatchObject([{ node: 'a', tag: 'tow_hitch', holds: [], kind: 'free', startRadius: null }]);
    doc.nodes[2]!.options = { tag: 'fifthwheel' };
    expect(openTags(doc)).toEqual([{ node: 'c', tag: 'fifthwheel' }]);
  });
});

describe('systems', () => {
  it('follow their nodes when those are renamed, and lose the rows on nodes deleted', () => {
    const doc = { nodes: [...nodes(), { id: 'd', partId: 'p', pos: [0, 1, 0], weight: 1 }], beams: [], tris: [], proxy: { parts: {}, refNodes: null }, systems: [{ id: 's', partId: 'p', label: 'x', sections: { ...bars, rails: { r: { 'links:': ['a', 'd'], capped: true } } } }] } as unknown as Project;
    expect([...nodesOfSystem(doc.systems![0]!)].sort()).toEqual(['a', 'b', 'c', 'd']);
    renameNode(doc, 'd', 'dd');
    expect(rowsOf(doc.systems![0]!.sections.torsionbars).rows[0]).toEqual({ values: { 'id1:': 'a', 'id2:': 'b', 'id3:': 'c', 'id4:': 'dd' }, options: { spring: 5 } });
    expect(doc.systems![0]!.sections.rails).toEqual({ r: { 'links:': ['a', 'dd'], capped: true } });
    deleteNodes(doc, ['dd']);
    expect(rowsOf(doc.systems![0]!.sections.torsionbars).rows).toHaveLength(1);
    expect(doc.systems![0]!.sections.rails).toBeUndefined();
  });

  it('go in after what the part has, by column name, with no option running on', () => {
    const had = [['type', 'name', 'inputName', 'inputIndex'], { uiName: 'x' }, ['shaft', 's1', 'gearbox', 1]];
    const merged = mergeSection(had, [['type', 'name', 'inputName', 'inputIndex'], ['differential', 'd1', 's1', 1, { diffType: 'lsd' }]]);
    expect(merged).toEqual([['type', 'name', 'inputName', 'inputIndex'], ['shaft', 's1', 'gearbox', 1, { uiName: 'x' }], ['differential', 'd1', 's1', 1, { diffType: 'lsd' }]]);
    expect(mergeSection({ a: 1, b: { c: 1, d: 2 } }, { b: { c: 3 } })).toEqual({ a: 1, b: { c: 3, d: 2 } });
    expect(renameInSections({ x: { name: 'a' } }, () => 'z')).toEqual({ x: { name: 'a' } });
    expect(presentSections(bars, (id) => id !== 'd').torsionbars).toEqual(tableOf(['id1:', 'id2:', 'id3:', 'id4:'], [{ values: { 'id1:': 'a', 'id2:': 'b', 'id3:': 'b', 'id4:': 'c' }, options: { spring: 5, damp: 1 } }]));
  });
});

describe('changes to a fitted set', () => {
  const header = ['type', 'name', 'inputName', 'inputIndex'];
  const parts = {
    engine: { powertrain: [header, ['combustionEngine', 'mainEngine', 'dummy', 0], ['shaft', 'extra', 'mainEngine', 1]], mainEngine: { inertia: 0.1, maxRPM: 6000 } },
    intake: { mainEngine: { torqueModIntake: 5, maxRPM: 6500 } },
  };
  it('go into the set itself, keep what its other parts add, and are not written twice', () => {
    const used = new Set<string>();
    const mine = { powertrain: [header, ['combustionEngine', 'mainEngine', 'dummy', 0, { uiName: 'V8' }], ['differential', 'own', 'mainEngine', 1]], mainEngine: { inertia: 0.1, maxRPM: 9000 } };
    const out = overrideParts(parts, [{ sections: mine, remove: ['extra'], replaces: true }], used);
    expect(out.engine.powertrain).toEqual([header, ['combustionEngine', 'mainEngine', 'dummy', 0, { uiName: 'V8' }]]);
    expect(out.engine.mainEngine).toEqual({ inertia: 0.1, maxRPM: 9000 });
    expect(out.intake.mainEngine).toEqual({ torqueModIntake: 5, maxRPM: 9000 });
    expect(withoutUsed(mine, used)).toEqual({ powertrain: [header, ['differential', 'own', 'mainEngine', 1]] });
    expect(overrideParts(parts, [{ sections: mine }], new Set())).toBe(parts);
  });
});

describe('the game’s list', () => {
  it('starts every one of its systems as something a project can hold', () => {
    expect(starters().length).toBeGreaterThan(200);
    for (const s of starters()) {
      const { label, sections } = start(s.id, { taken: new Set(), nodes: ['a', 'b', 'c', 'd'] });
      const ok = SystemSchema.safeParse({ id: 's', partId: 'p', label, sections });
      expect(ok.success, `${s.id}: ${ok.error?.message}`).toBe(true);
      expect(Object.keys(sections).length, s.id).toBeGreaterThan(0);
    }
  });
  it('gives a second device its own name, turned by the last, and knows its settings', () => {
    const { sections } = start('device:differential', { taken: new Set(['differential']), nodes: [], input: 'gearbox' });
    expect(devicesIn([sections])).toEqual([{ name: 'differential2', type: 'differential', input: 'gearbox' }]);
    expect(settingsFor('mainEngine', [{ powertrain: [['type', 'name'], ['combustionEngine', 'mainEngine']] }]).inertia?.type).toBe('number');
    const sys = [{ id: 's', partId: 'p', label: 'Diff', sections }];
    expect(systemProblems(sys, [], () => true)).toMatchObject([{ id: 's', text: expect.stringContaining('gearbox') as string }]);
    expect(systemProblems(sys, [{ powertrain: [['type', 'name', 'inputName', 'inputIndex'], ['x', 'gearbox', 'dummy', 0], ['differential', 'differential2', 'gearbox', 1]] }], () => true)).toEqual([]);
  });
});

describe('typed values', () => {
  it('are read as what they are', () => {
    expect(readValue('1,500', 2)).toBe(1500);
    expect(readValue('12', 'node')).toBe('12');
    expect(readValue('true', 1)).toBe(true);
    expect(readValue('["a", "b"]', '')).toEqual(['a', 'b']);
    expect(readValue('[1, ', 1)).toBeUndefined();
    expect(isGrid([['rpm', 'torque'], [0, 10], [1000, 50]])).toBe(true);
    expect(isGrid([[1, 2], [3]])).toBe(false);
  });
});

describe('what else a driven car’s parts say', () => {
  const header = ['func', 'mesh', 'idRef:', 'idX:', 'idY:'];
  it('comes over with the game’s values, less what comes another way', () => {
    const body = {
      slotType: 'x', nodes: [['id']], scalebeamSpring: 2, hoodLatch: { a: 1 }, glowMap: { lamp: { off: 'lamp', on: 'lamp_on' } },
      variables: [['name', 'type', 'default'], ['$tank', 'range', 40], ['$other', 'range', 1]],
      controller: [['fileName'], ['advancedCouplerControl', { name: 'hoodLatch' }], ['gauges/analogOdometer', { name: 'odo' }]],
      mainTank: { startingFuelCapacity: '$tank', fuelCapacity: '$=$wheel*2', label: '$components.x' },
    };
    const s = carriedSections(body, new Set(['hoodLatch']));
    expect(Object.keys(s).sort()).toEqual(['controller', 'glowMap', 'mainTank', 'variables']);
    expect(rowsOf(s.controller).rows.map((r) => r.values.fileName)).toEqual(['gauges/analogOdometer']);
    expect(rowsOf(s.variables).rows.map((r) => r.values.name)).toEqual(['$tank']);
    expect(openValues(s)).toEqual(['$=$wheel*2']);
    expect(withValues(s, new Map([['$=$wheel*2', 50]])).mainTank).toEqual({ startingFuelCapacity: '$tank', fuelCapacity: 50, label: '$components.x' });
  });
  it('moves the mod’s own meshes, and leaves out a row whose mesh isn’t in it', () => {
    const props = [header, ['rpm', 'needle', 'a', 'b', 'c'], ['rpm', 'gone', 'a', 'b', 'c'], ['lowbeam', 'SPOTLIGHT', 'a', 'b', 'c', { lightRange: 80 }]];
    expect(movedMeshes(props)).toEqual(['needle', 'gone']);
    expect(withExportedMeshes(props, (m) => (m === 'needle' ? 'mod_needle' : undefined))).toEqual([header, ['rpm', 'mod_needle', 'a', 'b', 'c'], ['lowbeam', 'SPOTLIGHT', 'a', 'b', 'c', { lightRange: 80 }]]);
    expect(nameInModel('src_1:bx_needle/2')).toBe('bx_needle');
  });
});

describe('a coupler the car opens its own way', () => {
  it('comes over as it is, and goes when a hinge has taken its place', () => {
    const tables = { controller: [['fileName'], ['advancedCouplerControl', { name: 'tiltLocks' }], ['advancedCouplerControl', { name: 'doorL' }]], tiltLocks: { couplerNodes: [['cid1', 'cid2'], ['a', 'b']] }, doorL: { couplerNodes: [['cid1', 'cid2'], ['c', 'd']] } };
    const all = carriedSections(tables);
    expect(Object.keys(all).sort()).toEqual(['controller', 'doorL', 'tiltLocks']);
    const rest = withoutLatches(all, new Set(['doorL']));
    expect(Object.keys(rest).sort()).toEqual(['controller', 'tiltLocks']);
    expect(JSON.stringify(rest.controller)).not.toContain('doorL');
  });
});

describe('numbers worked into another part’s (the cabin muffling each door and window adds)', () => {
  it('add up within a part', () => {
    expect(mergeSection({ cabinFilterCoef: 0.12, windNode: 'f15' }, { '$+cabinFilterCoef': 0.06 })).toEqual({ cabinFilterCoef: 0.18, windNode: 'f15' });
    expect(mergeSection({ '$+cabinFilterCoef': 0.03 }, { '$+cabinFilterCoef': 0.04 })).toEqual({ '$+cabinFilterCoef': 0.07 });
    expect(mergeSection({ '$+cabinFilterCoef': 0.2 }, { cabinFilterCoef: 0.28 })).toEqual({ cabinFilterCoef: 0.48 });
  });
  it('have their plain value in the main part, above all that add to it', () => {
    const r = basesFirst([{ sections: { sounds: { '$+cabinFilterCoef': 0.2 } } }, { sections: { sounds: { cabinFilterCoef: 0.28, windNode: 'a' } } }]);
    expect(r.first).toEqual({ sounds: { cabinFilterCoef: 0.28 } });
    expect(r.systems[1]!.sections).toEqual({ sounds: { windNode: 'a' } });
  });
});

describe('what a part’s points hold', () => {
  it('reads the fuel and coolant groups, and where they stop', () => {
    const body = { nodes: [['id', 'posX', 'posY', 'posZ'], { engineGroup: ['fuel'] }, ['ft1', 0, 0, 0], { engineGroup: '' }, ['b1', 0, 0, 0], ['r1', 0, 0, 0, { engineGroup: 'radiator' }], ['b2', 0, 0, 0], { engineGroup: ['engine_block', 'engine_intake'] }, ['e1', 0, 0, 0]] };
    expect([...engineGroups(body)]).toEqual([['ft1', 'fuel'], ['r1', 'radiator'], ['e1', ['engine_block', 'engine_intake']]]);
    expect(engineGroups(undefined).size).toBe(0);
  });

  it('a slot the car has twice is walked twice, each with its own settings', () => {
    const body = { slots2: [['name', 'allowTypes', 'denyTypes', 'default', 'description'], ['bulb', ['bulb'], [], 'bulb_5w', 'R', { variables: { $x: -0.1 } }], ['bulb', ['bulb'], [], 'bulb_5w', 'L', { variables: { $x: 0.1 } }]] } as unknown as JbeamObject;
    const find = (p: string) => (p === 'car' ? body : {});
    const slots = carSlots('car', [{ part: 'bulb_5w', path: '/bulb/', slot: 'bulb' }], find);
    expect(slots.map((s) => [s.path, s.nth])).toEqual([['/', 0], ['/bulb/', 0], ['/bulb#2/', 1]]);
    expect(slots.slice(1).map((s) => slotVariables(body, s.slot, s.nth).$x)).toEqual([-0.1, 0.1]);
  });

  it('a shared seat is whose the slot above says', () => {
    expect(seated('seat_offroad_yellow', 'seat_occupant', { nodeMove: { x: 0.3, y: 0, z: 1 }, variables: { $seatID: 'FL' } })).toMatchObject({ id: 'FL', move: [0.3, 0, 1] });
    expect(seated('seat_offroad_yellow', 'seat_occupant', { nodeMove: { x: 0.3, y: 0, z: 1 } })).toBeNull();
    expect(seated('etki_seat', 'seat_occupant_RR', { nodeMove: {}, variables: { $seatID: 'x' } })?.id).toBe('RR');
  });

  it('a car comes with its configuration’s own tuning', () => {
    const table = [['name', 'type', 'unit', 'category', 'default', 'min', 'max', 'title', 'description'], ['$fuel', 'range', 'L', 'Fuel', 25, 0, 50, 'Fuel', 'x']];
    expect(tuningOf([{ variables: table }], { $fuel: 50, $spring_F: 1 })).toEqual({ $fuel: 50 });
    const tuned = tunedSections({ energyStorage: [['type', 'name']], variables: table }, { $fuel: 50 });
    expect((tuned.variables as unknown[][])[1]![4]).toBe(50);
    expect(tunedSections({ variables: table }, { $other: 1 }).variables).toBe(table);
  });
});

describe('rows on nodes the car doesn’t have', () => {
  const car = (more: Record<string, boolean>) => [{ id: 's', label: 'Handbrake', partId: 'p', sections: { props: [['func', 'mesh', 'idRef:', 'idX:', 'idY:'], ['dummy', 'lever', 'sh1', 'sh2', 'sh3', more]] } }] as unknown as Parameters<typeof systemProblems>[0];
  it('are a problem, unless the game marks them optional', () => {
    expect(systemProblems(car({}), [], () => false)).toHaveLength(1);
    expect(systemProblems(car({ optional: true }), [], () => false)).toEqual([]);
  });
});
