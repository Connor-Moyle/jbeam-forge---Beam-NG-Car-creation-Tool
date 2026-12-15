import { describe, expect, it } from 'vitest';
import { flexMeshes, propMeshes } from '@shared/beamng/cutSets';
import type { JbeamObject } from '@shared/jbeam/parse';
import { bakeSlotOffsets } from '../../src/shared/suspension/slotPlaces';
import { bakeComponents, barHold, coordinate, definedNodes, externalNodeRefs, planeDistance, scaleSteering, setGroups, shiftOffset, slender, thickness, transplantSuspension, tuningVariables, type V3 } from '@shared/suspension/transplant';
import { translation } from '@shared/mesh/meshEdit';
import { trackMatrix, trackMoves } from '@shared/suspension/track';

const PARTS: Record<string, JbeamObject> = {
  car_suspension_F: {
    information: { name: 'Front Suspension' },
    slotType: 'car_suspension_F',
    slots2: [
      ['name', 'allowTypes', 'denyTypes', 'default', 'description'],
      ['car_coilover_F', ['car_coilover_F'], [], 'car_coilover_F', 'Front Coilovers'],
      ['wheel_F_5', ['wheel_F_5'], [], 'steelwheel_F', 'Front Wheels', { nodeOffset: { x: '$=$trackoffset_F + 0.26', y: -1.3, z: 0.3 } }],
    ],
    variables: [
      ['name', 'type', 'unit', 'category', 'default', 'min', 'max', 'title', 'description'],
      ['$camber_F', 'range', '', 'Wheel Alignment', 1, 0.95, 1.05, 'Camber', 'Camber angle', { stepDis: 0.001 }],
    ],
    flexbodies: [['mesh', '[group]:'], ['car_arm_F', ['car_arm_F']], ['car_not_exported', ['x']]],
    nodes: [['id', 'posX', 'posY', 'posZ'], { group: 'car_arm_F' }, ['fh1r', -0.7, -1.3, 0.3], ['fh1l', 0.7, -1.3, 0.3]],
    beams: [['id1:', 'id2:'], { beamSpring: 1000 }, ['fh1r', 'fx1r'], ['fh1l', 'fx1l'], ['fh1r', 'fh1l']],
    rails: { strut_FR: { 'links:': ['fh1r', 'fx1r'] } },
  },
  car_coilover_F: {
    information: { name: 'Front Coilovers' },
    slotType: 'car_coilover_F',
    beams: [['id1:', 'id2:'], ['fh1r', 'fx9r']],
  },
};

const BODY: [string, V3][] = [
  ['fx1r', [-0.6, -1.3, 0.5]],
  ['fx1l', [0.6, -1.3, 0.5]],
  ['fx9r', [-0.6, -1.3, 0.9]],
  ['fh1r', [-0.7, -1.3, 0.3]],
];

describe('placing formulas', () => {
  const vars = new Map([['$off', 0.05], ['$w', 0.4], ['$components.lift.front', -0.06], ['$components.wide', 1]]);
  it.each([
    ['$=case($trackwidth_F == nil, $off+0.25, $trackwidth_F)', 0.3],
    ['$=case($w == nil, $off+0.25, $w)', 0.4],
    ['$=$loadPosition == nil and 0 or $loadPosition', 0],
    ['$=-6.10 + ($dollyOffsetY or 0)', -6.1],
    ['$=0.5628+$components.lift.front', 0.5028],
    ['$=$components.wide==true and 16 or 12', 16],
    ['$=13.563-$w*2+0.62', 13.383],
    ['$off', 0.05],
  ])('%s', (f, v) => expect(coordinate(f, vars)).toBeCloseTo(v));
  it('says so when it can’t read one', () => expect(coordinate('$=sin($w)', vars)).toBeNaN());
});

describe('suspension jbeam transplant', () => {
  const run = (parts: Record<string, JbeamObject>, offset: V3 = [0, 0, 0]) => transplantSuspension({ parts: bakeSlotOffsets(parts), root: 's', anchors: {}, offset, partPrefix: 'm_', nodePrefix: 'f_', target: [], meshNames: {}, tuning: {} }).parts;

  it('a wheel that states the hub’s axle end again keeps its own place and weight (the MD-Series’ split wheels)', () => {
    const out = run({
      s: {
        slotType: 's',
        components: { mount: { z: 0.1 } },
        slots2: [['name', 'allowTypes', 'denyTypes', 'default', 'description'], ['wheel_x', ['wheel_x'], [], 'w', 'Wheel', { nodeOffset: { x: -0.01, y: -1.4, z: '$=0.5+$components.mount.z' } }], ['mount', ['mount'], [], 'high', 'Mount']],
        nodes: [['id', 'posX', 'posY', 'posZ'], ['sw1', 1.22, -1.4, 0.5, { nodeWeight: 4 }], ['in', 0.6, -1.4, 0.5, { nodeWeight: 4 }]],
        beams: [['id1:', 'id2:'], { beamSpring: 40_000_000 }, ['sw1', 'in']],
      },
      high: { slotType: 'mount', components: { mount: { z: -0.06 } } },
      w: { slotType: 'wheel_x', nodes: [['id', 'posX', 'posY', 'posZ'], { nodeWeight: 20 }, ['sw1', 1.28, 0, 0]] },
    }, [0.1, 0, 0]);
    const rows = (p: string) => (out[p]!.nodes as unknown[][]).filter((r) => r[0] === 'f_sw1');
    expect(rows('m_w')).toEqual([['f_sw1', expect.closeTo(1.37), expect.closeTo(-1.4), expect.closeTo(0.44)]]);
    expect(rows('m_s')[0]!.slice(0, 4)).toEqual(['f_sw1', expect.closeTo(1.32), -1.4, 0.5]);
    expect((rows('m_s')[0]![4] as { nodeWeight: number }).nodeWeight).toBe(4);
  });

  it('hangs on the car’s own point however light, on a copy of that car (the Scintilla), and passes over another car’s light node', () => {
    const parts: Record<string, JbeamObject> = { s: { slotType: 's', nodes: [['id', 'posX', 'posY', 'posZ'], ['h', 0.7, 0, 0.3]], beams: [['id1:', 'id2:'], { beamSpring: 30_000_000 }, ['h', 'f1']] } };
    const at = (id: string) =>
      transplantSuspension({ parts, root: 's', anchors: { f1: [0.5, 0, 0.3] }, offset: [0, 0, 0], partPrefix: 'm_', nodePrefix: 'f_', meshNames: {}, tuning: {}, target: [{ id, pos: [0.5, 0, 0.3], weight: 1 }, { id: 'b1', pos: [0.4, 0.3, 0.3], weight: 20 }, { id: 'b2', pos: [0.4, -0.3, 0.3], weight: 20 }, { id: 'b3', pos: [0.4, 0, 0.6], weight: 20 }] });
    expect(at('f1').attached).toEqual({ f1: 'f1' });
    expect((at('f1').parts.m_s!.nodes as unknown[]).length).toBe(2);
    expect((at('x9').parts.m_s!.nodes as unknown[]).length).toBe(3);
  });

  it('tells a lamp in one of its slots the nodes’ names here and its place, moved with the set (the Percheron’s tail lights)', () => {
    const out = run({
      s: { slotType: 's', nodes: [['id', 'posX', 'posY', 'posZ'], ['a', 0.5, 1, 0.5]], slots2: [['name', 'allowTypes', 'denyTypes', 'default', 'description'], ['lamp', ['bulb'], [], 'bulb', 'Lamp', { variables: { $electric: 'brake', $ref: 'a', $posX: 0.5, $rotX: 20 } }]] },
      bulb: { slotType: 'bulb', props: [['func', 'mesh', 'idRef:'], ['$electric', 'SPOTLIGHT', '$ref', { baseTranslationGlobal: { x: '$posX' } }]] },
    }, [0.1, 0, 0]);
    expect(((out.m_s!.slots2 as unknown[][])[1]!.at(-1) as { variables: unknown }).variables).toEqual({ $electric: 'brake', $ref: 'f_a', $posX: 0.6, $rotX: 20 });
  });

  it('works out a switch on a component it brings along in the game, not here', () => {
    const wheel = { slotType: 's', pressureWheels: [['name'], { numRays: '$=$components.single==true and 16 or 12' }] };
    expect(JSON.stringify(run({ s: wheel }).m_s)).toContain('"numRays":12');
    expect(JSON.stringify(run({ s: { ...wheel, components: { single: true } } }).m_s)).toContain('==true and 16 or 12');
  });


  it('finds the body nodes a set attaches to', () => {
    const vehicle = new Map<string, V3>([...BODY, ['unrelated', [0, 0, 0]]]);
    expect(externalNodeRefs(PARTS, vehicle)).toEqual({ fx1r: [-0.6, -1.3, 0.5], fx1l: [0.6, -1.3, 0.5], fx9r: [-0.6, -1.3, 0.9] });
    expect([...definedNodes(PARTS.car_suspension_F!).keys()]).toEqual(['fh1r', 'fh1l']);
  });

  it('a wider track moves the hub nodes out, not the whole set, and the wheel slots with them', () => {
    // The set's own track is 1.5 m and the axle wants 1.6: 5 cm out per side, about the set's centre line (x = 0.1 here).
    const track = { half: 0.75, d: 0.05, centre: 0.1 };
    const r = transplantSuspension({ parts: PARTS, root: 'car_suspension_F', anchors: {}, offset: [0.1, 0, 0], partPrefix: 'm_F_', nodePrefix: 'f_', target: [], meshNames: {}, tuning: {}, track });
    const s = r.parts.m_F_car_suspension_F!;
    const rows = (s.nodes as unknown[][]).filter((n) => typeof n[0] === 'string' && n[0].startsWith('f_'));
    expect(rows.map((n) => n[1])).toEqual([expect.closeTo(-0.65), expect.closeTo(0.85)]);
    // Wheel slot offset (a variable plus a number) moves out by the same; y and z only move with the set.
    const slot = (s.slots2 as unknown[][]).find((row) => row[0] === 'wheel_F_5')!.at(-1) as { nodeOffset: { x: string; y: number } };
    expect(slot.nodeOffset.x).toBe('$=($trackoffset_F + 0.26) + 0.15');
    expect(slot.nodeOffset.y).toBe(-1.3);
    // An inboard node (a subframe's) stays where it is.
    const inboard = { ...PARTS, car_suspension_F: { ...PARTS.car_suspension_F!, nodes: [['id', 'posX', 'posY', 'posZ'], ['fx0', 0, -1.3, 0.3], ['fh1r', -0.7, -1.3, 0.3]] } };
    const r2 = transplantSuspension({ parts: inboard, root: 'car_suspension_F', anchors: {}, offset: [0, 0, 0], partPrefix: 'm_F_', nodePrefix: 'f_', target: [], meshNames: {}, tuning: {}, track: { half: 0.75, d: 0.05, centre: 0 } });
    expect((r2.parts.m_F_car_suspension_F!.nodes as unknown[][]).slice(1).map((n) => n[1])).toEqual([0, -0.75]);
  });

  it('eases a torsion bar whose lever the narrower track shortened, so its point feels what it did', () => {
    const parts = {
      car_suspension_F: {
        slotType: 'car_suspension_F',
        nodes: [['id', 'posX', 'posY', 'posZ'], ['link', -0.6, -1.2, 0.2], ['arm', -0.6, -1.1, 0.2]],
        torsionbars: [['id1:', 'id2:', 'id3:', 'id4:'], { spring: 300000, damp: 0.5 }, ['link', 'in1', 'in2', 'arm'], { spring: '$=$arb*2' }, ['link', 'in1', 'in2', 'arm', { vkTag: 'x' }]],
      },
    } as unknown as Record<string, JbeamObject>;
    const bars = (d: number) => {
      const r = transplantSuspension({ parts, root: 'car_suspension_F', anchors: { in1: [-0.4, -1, 0.2], in2: [-0.4, -1.4, 0.2] }, offset: [0, 0, 0], partPrefix: 'm_', nodePrefix: 'f_', target: [], meshNames: {}, tuning: {}, track: { half: 0.75, d, centre: 0 } });
      return (r.parts.m_car_suspension_F!.torsionbars as unknown[][]).filter((x): x is unknown[] => Array.isArray(x)).slice(1).map((row): unknown => row[4]);
    };
    // The lever goes from 20 cm to 10: a quarter of the spring.
    expect(bars(-0.1)).toEqual([{ spring: 75000, damp: 0.125 }, { vkTag: 'x', spring: '$=($arb*2)*0.25', damp: 0.125 }]);
    expect(bars(0)).toEqual([undefined, { vkTag: 'x' }]);
  });

  it('nodes follow the meshes the user moved on their own; a node shared by two moved meshes takes their mean', () => {
    const parts: Record<string, JbeamObject> = {
      s: {
        slotType: 's',
        flexbodies: [['mesh', '[group]:'], ['arm_R', ['arm_R']], ['hub_R', ['hub_R']], ['frame', ['frame']]],
        nodes: [['id', 'posX', 'posY', 'posZ'], { group: 'frame' }, ['in', -0.3, -1, 0.3], { group: 'arm_R' }, ['bj', -0.7, -1, 0.3, { group: ['arm_R', 'hub_R'] }], ['top', -0.6, -1, 0.6, { group: 'hub_R' }], ['fx', '$=-0.6', -1, 0.6, { group: 'hub_R' }]],
      },
    };
    const moved = (meshTransforms: Record<string, number[]>) => {
      const r = transplantSuspension({ parts, root: 's', anchors: {}, offset: [0, 0, 0], partPrefix: 'm_', nodePrefix: 'f_', target: [], meshNames: { arm_R: 'arm', hub_R: 'hub', frame: 'frame' }, tuning: {}, meshTransforms });
      return Object.fromEntries((r.parts.m_s!.nodes as unknown[][]).filter((row) => typeof row[0] === 'string' && row[0] !== 'id').map((row) => [row[0] as string, row.slice(1, 4)]));
    };
    // Only the hub mesh moved 5 cm outward: its nodes go with it, the arm's inner pivot stays, and the
    // balljoint (shared by arm and hub) follows the hub since the arm wasn't touched. A formula
    // position moves as a formula.
    const out = translation([-0.05, 0, 0]);
    expect(moved({ hub_R: out })).toEqual({ f_in: [-0.3, -1, 0.3], f_bj: [-0.75, -1, 0.3], f_top: [-0.65, -1, 0.6], f_fx: ['$=(-0.6) + -0.05', -1, 0.6] });
    // Hub and arm both moved, by different amounts: the shared balljoint takes the mean.
    expect(moved({ hub_R: out, arm_R: translation([-0.01, 0, 0]) }).f_bj).toEqual([-0.73, -1, 0.3]);
  });

  it('a knuckle welded to its arm by a coupler stays on it when the arm stretches and the hub moves out', () => {
    // The pickup's desert IFS: the knuckle's top (fh2l, hub mesh) and the arm's end (fhc2l, arm mesh) are one
    // point, welded by a coupler 1 cm across. Moved apart by the track they never weld, the knuckle swings
    // free and the car sits on its bump stops.
    const parts: Record<string, JbeamObject> = {
      s: {
        slotType: 's',
        flexbodies: [['mesh', '[group]:'], ['arm_L', ['upperarm_FL']], ['hub_L', ['hub_FL']]],
        nodes: [
          ['id', 'posX', 'posY', 'posZ'],
          { group: 'upperarm_FL' },
          ['fx3l', 0.3, -1.4, 0.55],
          ['fhc2l', 0.77, -1.46, 0.53, { tag: 'upperarm_FL' }],
          { group: 'hub_FL' },
          ['fh2l', 0.77, -1.46, 0.53, { couplerTag: 'upperarm_FL', couplerRadius: 0.01, couplerWeld: true }],
          ['fh1l', 0.86, -1.52, 0.16, { couplerTag: 'upperarm_FL', couplerRadius: 0.01, couplerWeld: true }],
          { group: 'upperarm_FL' },
          ['fhc1l', 0.86, -1.52, 0.16, { tag: 'upperarm_FL' }],
          ['far', 0.6, -1.0, 0.9],
        ],
      },
    };
    // As the viewport moves them for a 30 cm narrower track: the hub in, the arm shortened from its pivot.
    const track = { half: 0.86, d: -0.15, centre: 0 };
    const meshTransforms = Object.fromEntries(trackMoves([{ key: 'arm_L', min: [0.3, -1.52, 0.16], max: [0.86, -1.4, 0.55] }, { key: 'hub_L', min: [0.77, -1.52, 0.16], max: [0.86, -1.46, 0.53] }], track).map((m) => [m.key, trackMatrix(m)]));
    expect(Object.keys(meshTransforms)).toEqual(['arm_L', 'hub_L']);
    const r = transplantSuspension({ parts, root: 's', anchors: {}, offset: [0, 0, 0], partPrefix: 'm_', nodePrefix: 'f_', target: [], meshNames: { arm_L: 'arm', hub_L: 'hub' }, tuning: {}, track, meshTransforms });
    const at = Object.fromEntries((r.parts.m_s!.nodes as unknown[][]).filter((row) => typeof row[0] === 'string' && row[0] !== 'id').map((row) => [row[0] as string, row.slice(1, 4) as number[]]));
    for (const [hub, arm] of [['f_fh2l', 'f_fhc2l'], ['f_fh1l', 'f_fhc1l']] as const) expect(Math.hypot(...at[hub]!.map((v, i) => v - at[arm]![i]!))).toBeLessThan(0.001);
    // A tagged node nowhere near a coupler moves as before.
    expect(at.f_far).toBeDefined();
  });

  it('renames, moves, re-attaches and re-points everything', () => {
    const anchors = externalNodeRefs(PARTS, new Map(BODY));
    const r = transplantSuspension({
      parts: PARTS,
      root: 'car_suspension_F',
      anchors,
      offset: [0, 0.2, 0.05],
      partPrefix: 'mymod_F_',
      nodePrefix: 'f_',
      target: [
        { id: 'b1r', pos: [-0.62, -1.1, 0.55] },
        { id: 'b1l', pos: [0.62, -1.1, 0.55] },
        { id: 'b9r', pos: [-0.6, -1.1, 0.95] },
      ],
      meshNames: { car_arm_F: 'front_arm' },
      tuning: { $camber_F: 1.02 },
    });
    expect(r.rootPart).toBe('mymod_F_car_suspension_F');
    expect(r.rootSlotType).toBe('mymod_F_car_suspension_F');
    expect(Object.keys(r.parts)).toEqual(['mymod_F_car_suspension_F', 'mymod_F_car_coilover_F']);
    const s = r.parts.mymod_F_car_suspension_F!;
    // Own nodes renamed and moved with the meshes.
    expect(s.nodes).toEqual([['id', 'posX', 'posY', 'posZ'], { group: 'car_arm_F' }, ['f_fh1r', -0.7, expect.closeTo(-1.1), expect.closeTo(0.35)], ['f_fh1l', 0.7, expect.closeTo(-1.1), expect.closeTo(0.35)]]);
    // Body attachments go to the new car's nearest nodes; own nodes use their new ids.
    expect(r.attached).toEqual({ fx1r: 'b1r', fx1l: 'b1l', fx9r: 'b9r' });
    expect(s.beams).toEqual([['id1:', 'id2:'], { beamSpring: 1000 }, ['f_fh1r', 'b1r'], ['f_fh1l', 'b1l'], ['f_fh1r', 'f_fh1l']]);
    expect(s.rails).toEqual({ strut_FR: { 'links:': ['f_fh1r', 'b1r'] } });
    expect(r.parts.mymod_F_car_coilover_F!.beams).toEqual([['id1:', 'id2:'], ['f_fh1r', 'b9r']]);
    // Own slots renamed, the game's wheel slot left alone.
    expect(s.slots2).toEqual([
      ['name', 'allowTypes', 'denyTypes', 'default', 'description'],
      ['mymod_F_car_coilover_F', ['mymod_F_car_coilover_F'], [], 'mymod_F_car_coilover_F', 'Front Coilovers'],
      ['wheel_F_5', ['wheel_F_5'], [], 'steelwheel_F', 'Front Wheels', { nodeOffset: { x: '$=$trackoffset_F + 0.26', y: -1.1, z: 0.35 } }],
    ]);
    // Flexbodies point at the exported meshes; unexported ones drop out.
    expect(s.flexbodies).toEqual([['mesh', '[group]:'], ['front_arm', ['car_arm_F']]]);
    // Tuning replaces the default.
    expect((s.variables as unknown[][])[1]![4]).toBe(1.02);
    expect(r.warnings).toEqual([]);
  });

  it('keeps attachment points on the suspension when the body has no structure yet', () => {
    const r = transplantSuspension({ parts: PARTS, root: 'car_suspension_F', anchors: { fx1r: [-0.6, -1.3, 0.5] }, offset: [0, 0, 0], partPrefix: 'm_', nodePrefix: 'f_', target: [], meshNames: {}, tuning: {} });
    expect((r.parts.m_car_suspension_F!.nodes as unknown[][]).at(-1)).toEqual(['f_fx1r', -0.6, -1.3, 0.5]);
    expect(r.warnings[0]).toMatch(/no structure yet/);
  });

  it('moves slot offsets: numbers add, expressions get + d', () => {
    expect(shiftOffset(-1.4, 0.2)).toBe(-1.2);
    expect(shiftOffset('$=$a + 1', 0.5)).toBe('$=($a + 1) + 0.5');
    expect(shiftOffset('$trackwidth_F', -0.1)).toBe('$=$trackwidth_F + -0.1');
    expect(shiftOffset('$trackwidth_F', 0)).toBe('$trackwidth_F');
  });

  it('points a slot it does not bring at another transplanted set', () => {
    const engine: Record<string, JbeamObject> = { eng: { slotType: 'car_engine', slots: [['type', 'default', 'description'], ['car_transmission', 'car_transmission_6M', 'Transmission']] } };
    const r = transplantSuspension({ parts: engine, root: 'eng', anchors: {}, offset: [0, 0, 0], partPrefix: 'm_E_', nodePrefix: 'e_', target: [], meshNames: {}, tuning: {}, slotRewrites: { car_transmission: { slotType: 'm_G_box_transmission', part: 'm_G_box_6M' } } });
    expect(r.parts.m_E_eng!.slots).toEqual([['type', 'default', 'description'], ['m_G_box_transmission', 'm_G_box_6M', 'Transmission']]);
    expect(r.rootSlotType).toBe('m_E_car_engine');
  });

  it("puts an engine's mounts on the gearbox's renamed nodes, not the nearest body node", () => {
    const engine = {
      eng: { information: { name: 'Engine' }, slotType: 'car_engine', nodes: [['id', 'posX', 'posY', 'posZ'], ['e1', 0, -1.2, 0.5]], beams: [['id1:', 'id2:'], ['e1', 'tra1']] },
    };
    const r = transplantSuspension({ parts: engine, root: 'eng', anchors: { tra1: [0, -0.8, 0.5] }, offset: [0, 0, 0], partPrefix: 'm_E_', nodePrefix: 'e_', target: [{ id: 'b1', pos: [0, -0.8, 0.5] }], meshNames: {}, tuning: {}, linkedNodes: { tra1: 'g_tra1' } });
    expect(r.parts.m_E_eng!.beams).toEqual([['id1:', 'id2:'], ['e_e1', 'g_tra1']]);
    expect(r.attached).toEqual({});
  });

  it("binds meshes on groups only the original car had to the new car's body group", () => {
    const set = {
      eng: {
        information: { name: 'Engine' },
        slotType: 'car_engine',
        nodes: [['id', 'posX', 'posY', 'posZ'], { group: 'car_engine' }, ['e1', 0, -1.2, 0.5], { group: '' }],
        flexbodies: [['mesh', '[group]:', 'nonFlexMaterials'], ['engine_block', ['car_engine']], ['radiator_hose', ['car_engine', 'car_radiator', 'car_body']]],
      },
    };
    const r = transplantSuspension({ parts: set, root: 'eng', anchors: {}, offset: [0, 0, 0], partPrefix: 'm_E_', nodePrefix: 'e_', target: [], meshNames: { engine_block: 'mod_block', radiator_hose: 'mod_hose' }, tuning: {}, fallbackGroup: 'mod_body' });
    expect(r.parts.m_E_eng!.flexbodies).toEqual([['mesh', '[group]:', 'nonFlexMaterials'], ['mod_block', ['car_engine', 'mod_body']], ['mod_hose', ['car_engine', 'mod_body']]]);
  });

  it('lists the tuning variables', () => {
    expect(tuningVariables(PARTS)).toEqual([{ name: '$camber_F', unit: '', category: 'Wheel Alignment', title: 'Camber', description: 'Camber angle', default: 1, min: 0.95, max: 1.05, step: 0.001 }]);
  });
});

describe('engine sets from another car (regressions from a real export)', () => {
  // An engine whose set also has its own transaxle part, and option parts that use the block's nodes.
  const ENGINE: Record<string, JbeamObject> = {
    car_engine: {
      slotType: 'car_engine',
      slots: [['type', 'default', 'description'], ['car_transaxle', 'car_transaxle_7DCT', 'Transaxle'], ['car_exhaust', 'car_exhaust', 'Exhaust']],
      nodes: [['id', 'posX', 'posY', 'posZ'], ['e1r', -0.15, -1.9, 0.17], ['e1l', 0.15, -1.9, 0.17]],
      beams: [['id1:', 'id2:'], ['e1r', 'e1l'], ['e1r', 'b7r']],
    },
    car_transaxle_7DCT: { slotType: 'car_transaxle', nodes: [['id', 'posX', 'posY', 'posZ'], ['tra1r', -0.2, -2.5, 0.2]] },
    car_exhaust: { slotType: 'car_exhaust', beams: [['id1:', 'id2:'], ['e1r', 'b20']] },
  };
  const target = [
    { id: 'b7r', pos: [-0.14, -1.87, 0.18] as V3 },
    { id: 'b21', pos: [0.14, -1.3, 0.17] as V3 },
    { id: 'b20', pos: [0, -3, 0.3] as V3 },
  ];

  it('never attaches the engine block’s own nodes to the body (an options anchor list names them)', () => {
    const r = transplantSuspension({
      parts: ENGINE,
      root: 'car_engine',
      // The anchors of the option parts: the exhaust uses e1r, which the engine part defines.
      anchors: { e1r: [-0.15, -1.9, 0.17], b7r: [-0.14, -1.87, 0.18], b20: [0, -3, 0.3] },
      offset: [0, 0, 0],
      partPrefix: 'mymod_E_',
      nodePrefix: 'e_',
      target,
      meshNames: {},
      tuning: {},
    });
    const nodes = (r.parts.mymod_E_car_engine!.nodes as unknown[][]).slice(1).map((n) => n[0]);
    expect(nodes).toEqual(['e_e1r', 'e_e1l']);
    expect(r.attached.e1r).toBeUndefined();
    expect(r.parts.mymod_E_car_exhaust!.beams).toEqual([['id1:', 'id2:'], ['e_e1r', 'b20']]);
  });

  it('points the engine’s transaxle slot at the chosen gearbox even when the set has its own transaxle', () => {
    const r = transplantSuspension({
      parts: ENGINE,
      root: 'car_engine',
      anchors: { b7r: [-0.14, -1.87, 0.18], b20: [0, -3, 0.3] },
      offset: [0, 0, 0],
      partPrefix: 'mymod_E_',
      nodePrefix: 'e_',
      target,
      meshNames: {},
      tuning: {},
      slotRewrites: { car_transaxle: { slotType: 'mymod_G_other_transmission', part: 'mymod_G_other_gearbox' } },
    });
    const rows = r.parts.mymod_E_car_engine!.slots as unknown[][];
    expect(rows[1]!.slice(0, 2)).toEqual(['mymod_G_other_transmission', 'mymod_G_other_gearbox']);
    expect(rows[2]!.slice(0, 2)).toEqual(['mymod_E_car_exhaust', 'mymod_E_car_exhaust']);
  });
});

describe('nodes with formula positions (the Autobello front suspension)', () => {
  const SUSP: Record<string, JbeamObject> = {
    car_suspension_F: {
      slotType: 'car_suspension_F',
      variables: [['name', 'type', 'unit', 'category', 'default', 'min', 'max', 'title', 'description'], ['$caster_F', 'range', 'm', 'Alignment', 0.02, -0.05, 0.05, 'Caster', '']],
      nodes: [['id', 'posX', 'posY', 'posZ'], ['fe11r', -0.57, '$=-1.147-$caster_F', 0.217], ['fh1r', -0.6, -1.2, 0.3]],
      beams: [['id1:', 'id2:'], ['fe11r', 'fh1r'], ['fe11r', 'b1r']],
    },
  };

  it('reads them as the set’s own nodes, at their default position', () => {
    const nodes = definedNodes(SUSP.car_suspension_F!);
    expect([...nodes.keys()]).toEqual(['fe11r', 'fh1r']);
    expect(nodes.get('fe11r')![1]).toBeCloseTo(-1.167, 6);
  });

  it('renames them like any of its nodes, and moves them with the set', () => {
    const r = transplantSuspension({
      parts: SUSP,
      root: 'car_suspension_F',
      // An anchor list that (wrongly) names one: it must not be attached to the body.
      anchors: { fe11r: [-0.57, -1.167, 0.217], b1r: [-0.5, -1.0, 0.5] },
      offset: [0, 0.1, 0],
      partPrefix: 'mymod_F_',
      nodePrefix: 'f_',
      target: [{ id: 'fe11r', pos: [-0.57, -1.06, 0.22] }, { id: 'b1r', pos: [-0.5, -0.9, 0.5] }],
      meshNames: {},
      tuning: {},
    });
    const rows = (r.parts.mymod_F_car_suspension_F!.nodes as unknown[][]).slice(1);
    expect(rows[0]).toEqual(['f_fe11r', -0.57, '$=(-1.147-$caster_F) + 0.1', 0.217]);
    expect(r.parts.mymod_F_car_suspension_F!.beams).toEqual([['id1:', 'id2:'], ['f_fe11r', 'f_fh1r'], ['f_fe11r', 'b1r']]);
  });
});

describe('two of the original car’s nodes landing on one', () => {
  it('drops the zero-length and repeated beams that would make', () => {
    const r = transplantSuspension({
      parts: { s: { slotType: 's', nodes: [['id', 'posX', 'posY', 'posZ'], ['fx1', 0, 0, 0]], beams: [['id1:', 'id2:'], ['fx1', 'b1'], ['fx1', 'b2'], ['b1', 'b2'], ['fx1', 'b1']] } },
      root: 's',
      anchors: { b1: [0, 1, 0], b2: [0, 1.01, 0] },
      offset: [0, 0, 0],
      partPrefix: 'm_',
      nodePrefix: 'f_',
      target: [{ id: 'body1', pos: [0, 1, 0] }],
      meshNames: {},
      tuning: {},
    });
    expect(r.parts.m_s!.beams).toEqual([['id1:', 'id2:'], ['f_fx1', 'body1']]);
  });
});

describe('a spring, its damper and its stops between the same two nodes (the pickup’s front coilover)', () => {
  it('all stay: only what the move made the same goes', () => {
    const parts: Record<string, JbeamObject> = {
      s: {
        slotType: 's',
        nodes: [['id', 'posX', 'posY', 'posZ'], ['hub', 0.6, -1.3, 0.3], ['top', 0.5, -1.3, 0.8]],
        beams: [['id1:', 'id2:'], { beamSpring: 93940, beamDamp: 0 }, ['hub', 'top'], { beamType: '|BOUNDED', beamSpring: 0, beamDamp: 8460 }, ['top', 'hub'], { beamLimitSpring: 251000 }, ['hub', 'top', { boundZone: 0.04 }], ['hub', 'b1'], ['hub', 'b2']],
      },
    };
    // b1 and b2 of the old car land on the same node of the new one.
    const r = transplantSuspension({ parts, root: 's', anchors: { b1: [0.5, -1.3, 0.5], b2: [0.5, -1.3, 0.51] }, offset: [0, 0, 0], partPrefix: 'm_', nodePrefix: 'f_', target: [{ id: 'n1', pos: [0.5, -1.3, 0.5] }], meshNames: {}, tuning: {} });
    const rows = (r.parts.m_s!.beams as unknown[][]).filter((b) => Array.isArray(b) && b[0] !== 'id1:');
    expect(rows.filter((b) => b.slice(0, 2).sort().join() === 'f_hub,f_top')).toHaveLength(3);
    expect(rows.filter((b) => b[1] === 'n1')).toHaveLength(1);
  });
});

describe('a point only optional beams reach (the pickup exhaust’s hangers on the long frame)', () => {
  it('is left out with its beams when the car has nothing there, and used when it has', () => {
    const run = (target: { id: string; pos: V3 }[]) =>
      transplantSuspension({
        parts: { s: { slotType: 's', nodes: [['id', 'posX', 'posY', 'posZ'], ['ex3r', 0, 0, 0]], beams: [['id1:', 'id2:'], { beamSpring: 44000 }, ['ex3r', 'f16'], ['ex3r', 'f22', { optional: true }]] } },
        root: 's', anchors: { f16: [0.2, 0, 0.2], f22: [0.2, 1.5, 0.2] }, offset: [0, 0, 0], partPrefix: 'm_', nodePrefix: 'e_', target, meshNames: {}, tuning: {},
      });
    const body: { id: string; pos: V3 }[] = [{ id: 'a', pos: [0.2, 0, 0.2] }, { id: 'b', pos: [-0.2, 0.5, 0.2] }, { id: 'c', pos: [0.4, 0.2, 0.5] }];
    const without = JSON.stringify(run(body).parts);
    expect(without).toContain('["e_ex3r","a"]');
    expect(without).not.toContain('f22');
    expect(JSON.stringify(run([...body, { id: 'd', pos: [0.2, 1.5, 0.2] }]).parts)).toContain('["e_ex3r","d",{"optional":true}]');
  });
});

describe('a node that slid on a rail (the Covet’s middle engine mount, on its front subframe)', () => {
  const slide = (parts: Record<string, JbeamObject>) => transplantSuspension({ parts, root: 's', anchors: {}, offset: [0, 0, 0], partPrefix: 'm_', nodePrefix: 'e_', target: [], meshNames: {}, tuning: {} });
  const HEAD = ['id:', 'railName', 'attached', 'fixToRail', 'tolerance', 'spring', 'strength', 'capStrength'];
  const NODES = [['id', 'posX', 'posY', 'posZ'], ['fx2', 0, 0, 0], ['fx2r', -0.3, 0, 0], ['fx2l', 0.3, 0, 0]];

  it('stays a plain node when the rail was the old car’s', () => {
    const r = slide({ s: { slotType: 's', nodes: NODES, slidenodes: [HEAD, ['fx2', 'enginemountnode', true, true, 0, 11001000, 'FLT_MAX', 'FLT_MAX']] } });
    expect(r.parts.m_s!.slidenodes).toBeUndefined();
    expect(JSON.stringify(r.parts.m_s!.nodes)).toContain('e_fx2');
  });

  it('keeps sliding on a rail the set brings', () => {
    const r = slide({
      s: { slotType: 's', nodes: NODES, slidenodes: [HEAD, ['fx2', 'mine', true, true, 0, 11001000, 'FLT_MAX', 'FLT_MAX'], ['fx2r', 'theirs', true, true, 0, 1, 'FLT_MAX', 'FLT_MAX']] },
      t: { slotType: 't', rails: { mine: { 'links:': ['fx2r', 'fx2l'] } } },
    });
    expect(r.parts.m_s!.slidenodes).toEqual([HEAD, ['e_fx2', 'mine', true, true, 0, 11001000, 'FLT_MAX', 'FLT_MAX']]);
  });
});

describe('a prop hung on the old car’s cabin (the Autobello transaxle’s clutch pedal)', () => {
  const PROPS = ['func', 'mesh', 'idRef:', 'idX:', 'idY:', 'baseRotation'];
  const r = transplantSuspension({
    parts: {
      g: {
        slotType: 'g',
        nodes: [['id', 'posX', 'posY', 'posZ'], ['tra1', 0, 1.2, 0.3], ['tra2', 0.2, 1.2, 0.3], ['tra3', 0, 1.4, 0.3]],
        beams: [['id1:', 'id2:'], ['tra1', 'f3']],
        props: [PROPS, ['clutch', 'pedal', 'b1l', 'b1ll', 'b1rr', { x: 0, y: 0, z: 0 }], ['rpm', 'shaft', 'tra1', 'tra2', 'tra3', { x: 0, y: 0, z: 0 }], ['gear', 'lever', 'tra1', 'b1l', 'tra3', { x: 0, y: 0, z: 0 }]],
      },
    },
    root: 'g',
    anchors: { b1l: [0.37, -0.5, 0.14], b1ll: [0.6, -0.5, 0.14], b1rr: [-0.6, -0.5, 0.14], f3: [0.1, 1.0, 0.3], spare: [0, 0, 0] },
    offset: [0, -3, 0],
    partPrefix: 'm_',
    nodePrefix: 'g_',
    target: [{ id: 'body1', pos: [0.3, -2.4, 0.2] }, { id: 'body2', pos: [-0.3, -2.2, 0.4] }, { id: 'body3', pos: [0, -1.9, 0.1] }],
    meshNames: { pedal: 'm_pedal', shaft: 'm_shaft', lever: 'm_lever' },
    tuning: {},
  });
  const text = JSON.stringify(r.parts.m_g);

  it('is left out, with the points it stood on', () => {
    expect((r.parts.m_g!.props as unknown[][]).map((row) => row[0])).toEqual(['func', 'rpm', 'gear']);
    expect(text).not.toContain('b1ll');
    expect(text).not.toContain('b1rr');
  });

  it('keeps a prop with a foot on the set, and makes only the mounting points something uses', () => {
    expect(text).toContain('g_b1l');
    expect(text).toContain('g_f3');
    expect(text).not.toContain('spare');
  });
});

describe('a part that fits several slots (the Sunburst’s intake, one for three engines)', () => {
  it('keeps fitting each of them under their new names', () => {
    const r = transplantSuspension({
      parts: {
        engine: { slotType: 'engine', slots2: [['name', 'allowTypes', 'denyTypes', 'default', 'description'], ['engine_1_6_intake', ['engine_1_6_intake'], [], 'intake', 'Intake']] },
        intake: { slotType: ['engine_1_6_intake', 'engine_2_0_intake'] },
      },
      root: 'engine',
      anchors: {},
      offset: [0, 0, 0],
      partPrefix: 'm_E_',
      nodePrefix: 'e_',
      target: [],
      meshNames: {},
      tuning: {},
    });
    expect(r.parts.m_E_intake!.slotType).toEqual(['m_E_engine_1_6_intake', 'm_E_engine_2_0_intake']);
    expect((r.parts.m_E_engine!.slots2 as unknown[][])[1]).toEqual(['m_E_engine_1_6_intake', ['m_E_engine_1_6_intake'], [], 'm_E_intake', 'Intake']);
    expect(r.rootSlotType).toBe('m_E_engine');
  });
});

describe('a gearbox’s mount node, beamed to every corner of the engine (the Vivace’s)', () => {
  const box = (beams: unknown[][]) =>
    transplantSuspension({
      parts: { g: { slotType: 'g', nodes: [['id', 'posX', 'posY', 'posZ'], ['em1l', 0.4, -1.4, 0.5], ['tra1', 0.3, -1.2, 0.4]], beams: [['id1:', 'id2:'], ...beams] as JbeamObject['beams'] } },
      root: 'g',
      anchors: { e1l: [0.1, -1.3, 0.2], e2l: [0.1, -1.7, 0.3], e3l: [0.1, -1.3, 0.8], f1: [0.5, -1.4, 0.5] },
      offset: [0, 0, 0],
      partPrefix: 'm_',
      nodePrefix: 'g_',
      target: [
        { id: 'b1', pos: [0.6, -1.4, 0.5] },
        { id: 'b2', pos: [0.6, -1.2, 0.3] },
        { id: 'b3', pos: [0.6, -1.6, 0.7] },
        { id: 'b4', pos: [0.2, -1.4, 0.9] },
      ],
      meshNames: {},
      tuning: {},
      linkedNodes: { e1l: 'e_e1l', e2l: 'e_e2l', e3l: 'e_e3l' },
      held: ['em1l', 'tra1'],
    });
  const bolts = (r: ReturnType<typeof box>, node: string) => (r.parts.m_g!.beams as unknown[]).filter((row) => Array.isArray(row) && row[0] === node && /^b\d$/.test(String(row[1])));

  it('is not bolted to the body as well: the engine holds it', () => {
    const r = box([['em1l', 'e1l'], ['em1l', 'e2l'], ['em1l', 'e3l'], ['tra1', 'em1l'], ['tra1', 'e1l']]);
    expect(bolts(r, 'g_em1l')).toEqual([]);
    // The gearbox node with one beam to the engine is still held by the body, as on its own car.
    expect(bolts(r, 'g_tra1').length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(r.parts.m_g!.beams)).toContain('["g_em1l","e_e1l"]');
  });
});

describe('node groups given on a node’s own row (the BX rear suspension)', () => {
  it('count as the set’s, so meshes bound to them stay bound to them', () => {
    const parts: Record<string, JbeamObject> = {
      s: { slotType: 's', nodes: [['id', 'posX', 'posY', 'posZ'], ['rh1r', -0.64, 1.245, 0.2323, { group: ['bx_lowerarm_R', 'bx_hub_R'] }]] },
      bar: { slotType: 'bar', flexbodies: [['mesh', '[group]:'], ['bx_swaybar_R', ['bx_lowerarm_R', 'bx_body']]] },
    };
    expect([...setGroups(parts)].sort()).toEqual(['bx_hub_R', 'bx_lowerarm_R']);
    const r = transplantSuspension({ parts, root: 's', anchors: {}, offset: [0, 0, 0], partPrefix: 'm_', nodePrefix: 'r_', target: [], meshNames: { bx_swaybar_R: 'swaybar' }, tuning: {}, fallbackGroup: 'm_body' });
    expect(r.parts.m_bar!.flexbodies).toEqual([['mesh', '[group]:'], ['swaybar', ['bx_lowerarm_R', 'm_body']]]);
  });
});

describe('props of a borrowed set', () => {
  it('follow the mesh as exported, and are left out when it wasn’t; lights stay', () => {
    const r = transplantSuspension({
      parts: {
        e: {
          slotType: 'e',
          nodes: [['id', 'posX', 'posY', 'posZ'], ['e1', 0, 0, 0], ['e2', 1, 0, 0], ['e3', 0, 1, 0]],
          props: [['func', 'mesh', 'idRef:', 'idX:', 'idY:'], ['rpmspin', 'barstow_pulley', 'e1', 'e2', 'e3'], ['rpmspin', 'bx_driveshaft', 'e1', 'e2', 'e3'], ['lowhighbeam', 'SPOTLIGHT', 'e1', 'e2', 'e3']],
        },
      },
      root: 'e',
      anchors: {},
      offset: [0, 0, 0],
      partPrefix: 'm_',
      nodePrefix: 'e_',
      target: [],
      meshNames: { barstow_pulley: 'm_pulley' },
      tuning: {},
    });
    expect(r.parts.m_e!.props).toEqual([['func', 'mesh', 'idRef:', 'idX:', 'idY:'], ['rpmspin', 'm_pulley', 'e_e1', 'e_e2', 'e_e3'], ['lowhighbeam', 'SPOTLIGHT', 'e_e1', 'e_e2', 'e_e3']]);
  });
});

describe('a borrowed mesh whose own nodes lie flat (the Autobello’s tie rods, all at one height)', () => {
  it('also binds to the new car’s body, as it took a body node on its own car; one with depth stays as it was', () => {
    const r = transplantSuspension({
      parts: {
        s: {
          slotType: 's',
          nodes: [
            ['id', 'posX', 'posY', 'posZ'],
            { group: 'tierod_F' },
            ['fh3r', -0.53, -1.025, 0.31],
            ['fh3l', 0.53, -1.025, 0.31],
            ['st1r', -0.19, -1.126, 0.31],
            ['st1l', 0.19, -1.126, 0.31],
            { group: 'tierod_M' },
            ['st1rr', -0.295, -1.126, 0.31],
            ['st2r', -0.295, -1.254, 0.24],
            ['st3r', -0.295, -1.283, 0.395],
            ['st3l', 0.295, -1.283, 0.395],
            { group: '' },
          ],
          flexbodies: [['mesh', '[group]:'], ['tierod_F', ['tierod_F']], ['tierod_M', ['tierod_M']]],
        },
      },
      root: 's',
      anchors: {},
      offset: [0, 0, 0],
      partPrefix: 'm_',
      nodePrefix: 'f_',
      target: [],
      meshNames: { tierod_F: 'rod', tierod_M: 'rack' },
      tuning: {},
      fallbackGroup: 'm_body',
    });
    expect(r.parts.m_s!.flexbodies).toEqual([['mesh', '[group]:'], ['rod', ['tierod_F', 'm_body']], ['rack', ['tierod_M']]]);
  });

  it('knows points strung along one line from points spread about (the Lansdale’s panhard rod)', () => {
    expect(slender([[-0.62, 1.2465, 0.2428], [0.68, 1.1665, 0.3828], [0.66, 1.2465, 0.2428]])).toBe(true);
    expect(slender([[0, 0, 0], [1, 0, 0]])).toBe(true);
    expect(slender([[0, 0, 0], [0.5, 0, 0], [0.25, 0.3, 0]])).toBe(false);
  });

  it('measures how far points spread out of their plane', () => {
    expect(thickness([[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0]])).toBeLessThan(1e-6);
    expect(thickness([[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]])).toBeGreaterThan(0.1);
  });
});

describe('a borrowed mesh whose groups keep too few of the set’s nodes (the Hopper’s arms)', () => {
  it('also binds to the new car’s body, so it can be placed; one with enough stays as it was', () => {
    const r = transplantSuspension({
      parts: {
        s: {
          slotType: 's',
          nodes: [['id', 'posX', 'posY', 'posZ'], { group: 'hopper_lowerarm_F' }, ['faxs1r', -0.5, -1.4, 0.3], ['faxs1l', 0.5, -1.4, 0.3], { group: 'hopper_hub_F' }, ['fax1r', -0.7, -1.4, 0.3], ['fax2r', -0.7, -1.3, 0.4], ['fax5r', -0.7, -1.5, 0.35], { group: '' }],
          flexbodies: [['mesh', '[group]:'], ['hopper_lowerarm_F', ['hopper_lowerarm_F']], ['hopper_hub_F', ['hopper_hub_F']]],
        },
      },
      root: 's',
      anchors: {},
      offset: [0, 0, 0],
      partPrefix: 'm_',
      nodePrefix: 'f_',
      target: [],
      meshNames: { hopper_lowerarm_F: 'arm', hopper_hub_F: 'hub' },
      tuning: {},
      fallbackGroup: 'm_body',
    });
    expect(r.parts.m_s!.flexbodies).toEqual([['mesh', '[group]:'], ['arm', ['hopper_lowerarm_F', 'm_body']], ['hub', ['hopper_hub_F']]]);
  });
});

describe('attaching to the new car', () => {
  it('passes over a node too light for the beams that would land on it (the Barstow gearbox on the Autobello exhaust)', () => {
    const r = transplantSuspension({
      parts: { box: { slotType: 'box', nodes: [['id', 'posX', 'posY', 'posZ'], ['tra1', 0, 0, 0.3]], beams: [['id1:', 'id2:'], { beamSpring: 20_000_000 }, ['tra1', 'ex1r']] } },
      root: 'box',
      anchors: { ex1r: [0.3, 0, 0.3] },
      offset: [0, 0, 0],
      partPrefix: 'm_G_',
      nodePrefix: 'g_',
      target: [
        { id: 'e_ex1r', pos: [0.3, 0, 0.3], weight: 0.4 },
        { id: 'e_e1r', pos: [0.2, 0, 0.35], weight: 20 },
      ],
      meshNames: {},
      tuning: {},
    });
    expect(r.attached).toEqual({ ex1r: 'e_e1r' });
  });
});

describe('an attachment point with no body node close by', () => {
  it('stays where the set needs it, bolted to the nearest body nodes and heavy enough for them', () => {
    const r = transplantSuspension({
      parts: { s: { slotType: 's', nodes: [['id', 'posX', 'posY', 'posZ'], ['fh1r', -0.6, -1.3, 0.3]], beams: [['id1:', 'id2:'], ['fh1r', 'fx1r'], ['fh1r', 'fx2r']] } },
      root: 's',
      anchors: { fx1r: [-0.3, -1.45, 0.33], fx2r: [-0.3, -1.42, 0.47] },
      offset: [0, 0, 0],
      partPrefix: 'm_',
      nodePrefix: 'f_',
      target: [
        { id: 'b8r', pos: [-0.3, -1.8, 0.17], weight: 2 },
        { id: 'b13r', pos: [-0.55, -1.6, 0.58], weight: 2 },
        { id: 'b31r', pos: [-0.58, -0.93, 0.17], weight: 2 },
      ],
      meshNames: {},
      tuning: {},
    });
    const nodes = r.parts.m_s!.nodes as unknown[][];
    // Two points, two nodes: they no longer fall onto the same body node.
    expect(nodes.map((n) => n[0])).toEqual(['id', 'f_fh1r', 'f_fx1r', 'f_fx2r']);
    expect(nodes[2]!.slice(1, 4)).toEqual([-0.3, -1.45, 0.33]);
    expect((nodes[2]![4] as { nodeWeight: number }).nodeWeight).toBeGreaterThanOrEqual(2);
    const beams = (r.parts.m_s!.beams as unknown[]).filter(Array.isArray).slice(1) as string[][];
    expect(beams.slice(0, 2)).toEqual([['f_fh1r', 'f_fx1r'], ['f_fh1r', 'f_fx2r']]);
    expect(beams.slice(2).filter(([a]) => a === 'f_fx1r').map(([, b]) => b).sort()).toEqual(['b13r', 'b31r', 'b8r']);
  });
});

describe('a node its own car’s body also held', () => {
  it('is bolted to the new body with springs its weight can carry', () => {
    const r = transplantSuspension({
      parts: { s: { slotType: 's', nodes: [['id', 'posX', 'posY', 'posZ'], { nodeWeight: 0.5 }, ['fx0', 0, -1.1, 0.3], { nodeWeight: 5 }, ['fh5r', -0.6, -1.2, 0.3]], beams: [['id1:', 'id2:'], ['fx0', 'fh5r']] } },
      root: 's',
      anchors: {},
      offset: [0, 0, 0],
      partPrefix: 'm_',
      nodePrefix: 'f_',
      target: [
        { id: 'b1', pos: [0, -1, 0.3] },
        { id: 'b2', pos: [0.3, -1, 0.3] },
        { id: 'b3', pos: [-0.3, -1, 0.3] },
        { id: 'e1', pos: [0, -1.1, 0.35], structural: false },
      ],
      meshNames: {},
      tuning: {},
      held: ['fx0'],
    });
    const rows = r.parts.m_s!.beams as unknown[];
    const pairs = rows.filter(Array.isArray).slice(1) as string[][];
    // To the body's structure only (not the engine's e1), besides its own beam to the hub.
    expect(pairs.filter(([a]) => a === 'f_fx0').map(([, b]) => b).sort()).toEqual(['b1', 'b2', 'b3', 'f_fh5r']);
    const spring = (rows.find((x) => typeof x === 'object' && !Array.isArray(x) && (x as { beamSpring?: number }).beamSpring !== undefined && (x as { beamSpring: number }).beamSpring < 6_000_000) as { beamSpring: number }).beamSpring;
    expect(Math.sqrt((3 * spring) / 0.5) / 2000).toBeLessThanOrEqual(1.5 + 1e-9);
  });
});

describe('what a twisting spring pushes with', () => {
  it('is its spring over the lever squared, and the line it twists about takes the same back', () => {
    // The lower link of the Bolide's anti-roll bar, 7.5 cm off the line its arm turns about.
    const [p1, p2, p3, p4]: V3[] = [[0.075, 0.5, 0], [0, 0, 0], [0, 1, 0], [0, 0.5, 0.25]];
    const h = barHold(p1!, p2!, p3!, p4!)!;
    expect(h[0]).toBeCloseTo(1 / 0.075 ** 2, 3);
    expect(h[3]).toBeCloseTo(1 / 0.25 ** 2, 3);
    // Halfway along: each end takes half of both.
    expect(h[1]).toBeCloseTo((1 / 0.075 ** 2 + 1 / 0.25 ** 2) / 4, 3);
    expect(h[2]).toBeCloseTo(h[1], 6);
    expect(barHold(p1!, p2!, p2!, p4!)).toBeNull();
  });

  it('counts when a frame point is given its weight', () => {
    const weightOf = (spring: number) => {
      const r = transplantSuspension({
        parts: {
          s: {
            slotType: 's',
            nodes: [['id', 'posX', 'posY', 'posZ'], { nodeWeight: 5 }, ['a1', 0.5, 0.1, 0.3], ['a2', 0.5, 0.3, 0.3]],
            beams: [['id1:', 'id2:'], { beamSpring: 1_000_000 }, ['x1', 'a1'], ['x2', 'a2']],
            torsionbars: [['id1:', 'id2:', 'id3:', 'id4:'], { spring, damp: 1 }, ['x1', 'a1', 'a2', 'x2']],
          },
        },
        root: 's',
        anchors: { x1: [0.4, 0.1, 0.3], x2: [0.5, 0.3, 0.5] },
        offset: [0, 0, 0],
        partPrefix: 'm_',
        nodePrefix: 'f_',
        target: [{ id: 'b1', pos: [0, 0, 0.3] }, { id: 'b2', pos: [0, 0.6, 0.3] }, { id: 'b3', pos: [0, 0.3, 0.9] }, { id: 'b4', pos: [0.1, 0.3, 0] }],
        meshNames: {},
        tuning: {},
        bolt: 2_000_000,
      });
      const row = (r.parts.m_s!.nodes as unknown[]).find((n) => Array.isArray(n) && n[0] === 'f_x1') as [string, number, number, number, { nodeWeight: number }];
      return row[4].nodeWeight;
    };
    // 400,000 N·m/rad on a 10 cm lever is 40 MN/m.
    expect(weightOf(400_000)).toBeGreaterThan(weightOf(1));
    expect(Math.sqrt((40e6 + 1e6 + 4 * 2e6) / weightOf(400_000)) / 2000).toBeLessThanOrEqual(1.5 + 1e-9);
  });
});

describe('bolting a point to the body', () => {
  it('leaves alone a point the car barely holds', () => {
    const at = (target: { id: string; pos: [number, number, number]; loose?: boolean }[]) => {
      const r = transplantSuspension({ parts: { s: { slotType: 's', nodes: [['id', 'posX', 'posY', 'posZ'], ['h1', 0, 0, 0.5]], beams: [['id1:', 'id2:'], ['h1', 'st3r']] } }, root: 's', anchors: { st3r: [0, 0, 0] }, offset: [0, 0, 0], partPrefix: 'm_', nodePrefix: 'f_', target, meshNames: {}, tuning: {} });
      return ((r.parts.m_s!.beams as unknown[]).filter(Array.isArray) as string[][]).filter(([a]) => a === 'f_st3r').map(([, b]) => b);
    };
    const bolts = at([{ id: 'ref1r', pos: [0.1, 0, 0], loose: true }, { id: 'b1', pos: [0.2, 0, 0] }, { id: 'b2', pos: [-0.2, 0.1, 0] }, { id: 'b3', pos: [0, -0.2, 0.2] }]);
    expect(bolts.sort()).toEqual(['b1', 'b2', 'b3']);
  });

  it('adds a fourth bolt out of the plane when the nearest three lie flat with the point', () => {
    const r = transplantSuspension({
      parts: { s: { slotType: 's', nodes: [['id', 'posX', 'posY', 'posZ'], ['h1', 0, 0, 0.5]], beams: [['id1:', 'id2:'], ['h1', 'st3r']] } },
      root: 's',
      anchors: { st3r: [0, 0, 0] },
      offset: [0, 0, 0],
      partPrefix: 'm_',
      nodePrefix: 'f_',
      target: [
        { id: 'b1', pos: [0.2, 0, 0] },
        { id: 'b2', pos: [-0.2, 0.1, 0] },
        { id: 'b3', pos: [0, -0.2, 0] },
        { id: 'b4', pos: [0.1, 0.3, 0.01] },
        { id: 'b5', pos: [0, 0.2, 0.4] },
      ],
      meshNames: {},
      tuning: {},
    });
    const bolts = ((r.parts.m_s!.beams as unknown[]).filter(Array.isArray) as string[][]).filter(([a]) => a === 'f_st3r').map(([, b]) => b);
    expect(bolts.sort()).toEqual(['b1', 'b2', 'b3', 'b5']);
    expect(planeDistance([0, 0, 1], [0, 0, 0], [1, 0, 0], [0, 1, 0])).toBeCloseTo(1);
  });
});

describe('component switches (the Sunburst rally arms)', () => {
  it('writes the value the game takes when the mod declares no components', () => {
    const parts = { car_susp_F: { slotType: 'car_susp_F', nodes: [['id', 'posX', 'posY', 'posZ'], { nodeWeight: '$= $components.chassisStiffening == true and 3.0 or 2.0' }, ['f1', 0.5, -1.3, 0.3]] } };
    const t = transplantSuspension({ parts, root: 'car_susp_F', anchors: {}, offset: [0, 0, 0], partPrefix: 'mod_F_', nodePrefix: 'f_', target: [], meshNames: {}, tuning: {} });
    expect(JSON.stringify(t.parts.mod_F_car_susp_F!.nodes)).toContain('"nodeWeight":2');
    expect(bakeComponents('$= $foo + 1')).toBe('$= $foo + 1');
  });
});

describe('an axle beyond the first of its end (a twin-steer truck, a tandem)', () => {
  const parts: Record<string, JbeamObject> = {
    car_susp_R: {
      slotType: 'car_susp_R',
      slots2: [['name', 'allowTypes', 'denyTypes', 'default', 'description'], ['wheel_R_5', ['wheel_R_5'], [], 'wheel_01a_R', 'Rear Wheels']],
      nodes: [['id', 'posX', 'posY', 'posZ'], ['rw1l', 0.7, 1.3, 0.3], ['rw1r', -0.7, 1.3, 0.3]],
      hydros: [['id1:', 'id2:'], ['rw1l', 'rw1r', { factor: 0.2, steeringWheelLock: 600 }]],
      torsionHydros: [['id1:', 'id2:', 'id3:', 'id4:'], { factor: -0.5, steeringWheelLock: 720 }, ['rw1l', 'rw1r', 'rw1l', 'rw1r']],
    },
    wheel_01a_R: { slotType: 'wheel_R_5', pressureWheels: [['name', 'hubGroup', 'group', 'node1:', 'node2:'], ['RL', 'x', 'y', 'rw1l', 'rw1l']] },
  };
  const bring = (ownWheels: boolean) => transplantSuspension({ parts, root: 'car_susp_R', anchors: {}, offset: [0, 0, 0], partPrefix: 'mod_R2_', nodePrefix: 'r2_', target: [], meshNames: {}, tuning: {}, ownWheels });

  it('keeps the game’s wheel slot and hub node names as it comes, so every wheel of that lug count fits', () => {
    const t = bring(false);
    expect(t.parts.mod_R2_wheel_01a_R!.slotType).toBe('wheel_R_5');
    expect(JSON.stringify(t.parts.mod_R2_car_susp_R!.nodes)).toContain('"rw1l"');
  });

  it('with its own wheels, renames the wheel slot and the hub nodes like everything else', () => {
    const t = bring(true);
    expect(t.parts.mod_R2_wheel_01a_R!.slotType).toBe('mod_R2_wheel_R_5');
    expect(JSON.stringify(t.parts.mod_R2_car_susp_R!.nodes)).toContain('"r2_rw1l"');
    expect(JSON.stringify(t.parts.mod_R2_car_susp_R!.slots2)).toContain('"mod_R2_wheel_R_5"');
    expect(JSON.stringify(t.parts.mod_R2_wheel_01a_R!.pressureWheels)).toContain('"r2_rw1l"');
  });

  it('scales the steering travel of every kind of steering hydro', () => {
    const s = scaleSteering(parts, 0.5);
    const hydros = JSON.stringify(s.car_susp_R!.hydros);
    expect(hydros).toContain('"factor":0.1');
    expect(JSON.stringify(s.car_susp_R!.torsionHydros)).toContain('"factor":-0.25');
    expect(scaleSteering(parts, 1)).toBe(parts);
    expect(JSON.stringify(parts.car_susp_R!.hydros)).toContain('"factor":0.2');
  });
});

describe('a part in a slot with a node offset (the MD-Series’ own wheel in its hub’s wheel slot)', () => {
  it('moves its nodes to where the game puts them (x by the node’s side) and takes the offset off the row', () => {
    const parts: Record<string, JbeamObject> = {
      hub: { slotType: 'hub', slots2: [['name', 'allowTypes', 'denyTypes', 'default', 'description'], ['wheel_slot', ['wheel_slot'], [], 'wheel', 'Wheels', { nodeOffset: { x: '$=$trackoffset_F+0.215', y: -1.273, z: 0.43 } }]], variables: [['name', 'type', 'unit', 'category', 'default', 'min', 'max', 'title', 'description'], ['$trackoffset_F', 'range', 'm', 'Wheels', 0, -0.02, 0.05, 'Offset', '']] },
      wheel: { slotType: 'wheel_slot', nodes: [['id', 'posX', 'posY', 'posZ'], ['fw1l', 0.32, 0, 0], ['fw1r', -0.32, 0, 0]] },
    };
    const baked = bakeSlotOffsets(parts);
    expect([...definedNodes(baked.wheel!)]).toEqual([['fw1l', [0.535, -1.273, 0.43]], ['fw1r', [-0.535, -1.273, 0.43]]]);
    expect(JSON.stringify(baked.hub!.slots2)).not.toContain('nodeOffset');
    expect(JSON.stringify(parts.wheel!.nodes)).toContain('0.32,0,0');
    expect(bakeSlotOffsets(baked).wheel).toEqual(baked.wheel);
  });
});

describe('a set node past the plain-solver limit (the ETK 800’s rear subframe centre)', () => {
  it('is given the weight that puts it inside, and the rest are left as they are', () => {
    const parts: Record<string, JbeamObject> = {
      s: { slotType: 's', nodes: [['id', 'posX', 'posY', 'posZ'], { nodeWeight: 4 }, ['c', 0, 1.25, 0.68], ['a', 0.3, 1.2, 0.5], ['b', -0.3, 1.2, 0.5]], beams: [['id1:', 'id2:'], { beamSpring: 35_000_000 }, ['c', 'a'], ['c', 'b']] },
    };
    const t = transplantSuspension({ parts, root: 's', anchors: {}, offset: [0, 0, 0], partPrefix: 'm_', nodePrefix: 'r_', target: [], meshNames: {}, tuning: {} });
    const rows = (t.parts.m_s!.nodes as unknown[][]).filter((r) => typeof r[0] === 'string');
    const c = rows.find((r) => r[0] === 'r_c')!;
    // 70 MN/m on 4 kg is ω·Δt 2.09; at 1.9 it needs 4.9 kg.
    expect((c[c.length - 1] as { nodeWeight: number }).nodeWeight).toBe(4.9);
    expect(rows.find((r) => r[0] === 'r_a')!.length).toBe(4);
  });
});

describe('a node and a powertrain device of the same name (the Bastion’s driveshaft)', () => {
  const parts: Record<string, JbeamObject> = {
    shaft: {
      slotType: 'shaft',
      powertrain: [['type', 'name', 'inputName', 'inputIndex'], ['shaft', 'driveshaft', 'reactor', 1, { deformGroups: ['driveshaft'], breakTriggerBeam: 'driveshaft' }]],
      reactor: { 'torqueReactionNodes:': ['driveshaft', 'e1l'] },
      props: [['func', 'mesh', 'idRef:', 'idX:', 'idY:'], ['driveshaft', 'shaft_mesh', 'driveshaft', 'e1l', 'rdiff']],
      nodes: [['id', 'posX', 'posY', 'posZ'], ['driveshaft', 0, 0.5, 0.35], ['e1l', 0.2, 0, 0.3], ['e2l', 0.2, 0.1, 0.4]],
      beams: [['id1:', 'id2:'], ['driveshaft', 'e1l', { name: 'driveshaft', breakGroup: 'driveshaft' }], ['driveshaft', 'rdiff']],
    },
  };
  const t = transplantSuspension({ parts, root: 'shaft', anchors: { rdiff: [0, 1.6, 0.3] }, offset: [0, 0, 0], partPrefix: 'm_', nodePrefix: 'g_', target: [{ id: 'b1', pos: [0, 1.6, 0.4] }], linkedNodes: { rdiff: 'r_rdiff' }, meshNames: { shaft_mesh: 'm_shaft' }, tuning: {} }).parts.m_shaft!;

  it('renames the node where nodes go, and leaves the device, the beam and the groups their name', () => {
    expect(t.powertrain).toEqual(parts.shaft!.powertrain);
    expect(t.reactor).toEqual({ 'torqueReactionNodes:': ['g_driveshaft', 'g_e1l'] });
    expect((t.props as unknown[])[1]).toEqual(['driveshaft', 'm_shaft', 'g_driveshaft', 'g_e1l', 'r_rdiff']);
    expect((t.beams as unknown[])[1]).toEqual(['g_driveshaft', 'g_e1l', { name: 'driveshaft', breakGroup: 'driveshaft' }]);
  });

  it('joins another set of the same car by its nodes, with no stand-in on the body', () => {
    expect((t.beams as unknown[])[2]).toEqual(['g_driveshaft', 'r_rdiff']);
    expect((t.nodes as unknown[]).length).toBe(4);
  });
});

describe('a set still on the car it came with', () => {
  const on = (over: object) =>
    transplantSuspension({
      parts: { s: { slotType: 's', nodes: [['id', 'posX', 'posY', 'posZ'], { nodeWeight: 5 }, ['fl2r', -0.5, -2, 0.5], ['fh5r', -0.6, -1.2, 0.3], ['fa1', 0, -1, 0.3]], beams: [['id1:', 'id2:'], { beamSpring: 1000 }, ['fl2r', 'fh5r'], ['fh5r', 'gone1']] } },
      root: 's',
      anchors: { gone1: [0, -1.5, 1] },
      offset: [0, 0, 0],
      partPrefix: 'm_',
      nodePrefix: 'f_',
      target: [{ id: 'ff11r', pos: [-0.5, -2, 0.9] }, { id: 'b2', pos: [0.3, -1, 0.3] }, { id: 'b3', pos: [-0.3, -1, 0.9] }, { id: 'b4', pos: [0, -1.4, 0.3] }],
      meshNames: {},
      tuning: {},
      held: ['fl2r', 'fa1'],
      home: { joints: [{ node: 'fl2r', to: 'ff11r', options: { beamSpring: 19001000 } }, { node: 'fl2r', to: 'deleted' }], without: ['gone1'] },
      ...over,
    });

  it('is held by that car’s own beams, with no bolts, no made-up points and no added weight', () => {
    const r = on({});
    expect(r.asInGame).toBe(true);
    expect(r.parts.m_s!.beams).toEqual([['id1:', 'id2:'], ['f_fl2r', 'ff11r', { beamSpring: 19001000 }], { beamSpring: 1000 }, ['f_fl2r', 'f_fh5r']]);
    expect((r.parts.m_s!.nodes as unknown[][]).some((n) => n[0] === 'f_gone1')).toBe(false);
  });

  it('keeps the triangles and torsion bars the body has on it, where all their points are there', () => {
    const home = { joints: [{ node: 'fl2r', to: 'ff11r' }], without: ['gone1'], tris: [{ ids: ['b2', 'fl2r', 'b3'], options: { dragCoef: 5 } }, { ids: ['b2', 'fl2r', 'deleted'] }], bars: [{ ids: ['b2', 'b3', 'b4', 'fl2r'], options: { spring: 9 } }] };
    expect(on({ home }).parts.m_s!.triangles).toEqual([['id1:', 'id2:', 'id3:'], ['b2', 'f_fl2r', 'b3', { dragCoef: 5 }]]);
    expect(on({ home }).parts.m_s!.torsionbars).toEqual([['id1:', 'id2:', 'id3:', 'id4:'], ['b2', 'b3', 'b4', 'f_fl2r', { spring: 9 }]]);
    expect(on({ home, offset: [0, 0.1, 0] }).parts.m_s!.triangles).toBeUndefined();
  });

  it('has the model a formula picks, wherever it’s named, and the rows its makers wrote twice', () => {
    const shaft = "$=$components.bodyType.hatch == true and 'shaft' or 'other'";
    const parts = {
      s: {
        slotType: 'ax',
        components: { bodyType: { hatch: true }, halfshaft_model: 'rally' },
        nodes: [['id', 'posX', 'posY', 'posZ'], ['a1', 0, 0, 0], ['a2', 1, 0, 0], ['a3', 0, 1, 0]],
        beams: [['id1:', 'id2:'], ['a1', 'a2'], ['a1', 'a2']],
        props: [['func', 'mesh', 'idRef:', 'idX:', 'idY:'], ['driveshaft', shaft, 'a1', 'a2', 'a3'], ['fan', "$='gone'", 'a1', 'a2', 'a3']],
        flexbodies: [['mesh', '[group]:'], ["$= $components.halfshaft_model ~= nil and $components.halfshaft_model or 'plain'", ['g']]],
      },
    } as unknown as Record<string, JbeamObject>;
    expect([...flexMeshes(parts.s!), ...propMeshes(parts.s!)]).toEqual(['plain', 'rally', 'shaft', 'other', 'gone']);
    const r = on({ parts, anchors: {}, held: [], meshNames: { shaft: 'm_shaft', plain: 'm_plain', rally: 'm_rally' }, home: { joints: [], without: [] } }).parts.m_s!;
    expect((r.props as unknown[][]).slice(1).map((p) => p[1])).toEqual(["$=$components.bodyType.hatch == true and 'm_shaft' or 'other'"]);
    expect((r.flexbodies as unknown[][])[1]![0]).toBe("$= $components.halfshaft_model ~= nil and $components.halfshaft_model or 'm_plain'");
    expect(r.components).toMatchObject({ halfshaft_model: 'm_rally' });
    expect((r.beams as unknown[]).length).toBe(3);
    // Components that name points follow them too (the Percheron's fender mounts).
    const named = { s: { ...parts.s!, components: { fenders: { mount: 'a1' } } } } as unknown as Record<string, JbeamObject>;
    expect(on({ parts: named, anchors: {}, held: [], home: { joints: [], without: [] } }).parts.m_s!.components).toEqual({ fenders: { mount: 'f_a1' } });
    // On a car that says nothing of it, the "or" is what it gets.
    expect(bakeComponents(shaft)).toBe('other');
  });

  it('keeps what rests on a hub the game’s wheel brings', () => {
    const parts = { s: { slotType: 'ax', slots: [['type', 'default', 'description'], ['wheel_F', '', 'Wheels']], nodes: [['id', 'posX', 'posY', 'posZ'], ['a1', 0, 0, 0]], beams: [['id1:', 'id2:'], ['a1', 'fw1r']] } } as unknown as Record<string, JbeamObject>;
    expect(on({ parts, anchors: {}, held: [], home: { joints: [{ node: 'fw1r', to: 'b2' }], without: [] } }).parts.m_s!.beams).toEqual([['id1:', 'id2:'], ['fw1r', 'b2'], ['f_a1', 'fw1r']]);
  });

  it('holds its half shafts to the hubs, which come with another set', () => {
    const parts = { s: { slotType: 'box', nodes: [['id', 'posX', 'posY', 'posZ'], ['rdiff', 0, 1, 0]], beams: [['id1:', 'id2:'], ['rdiff', 'rw1r']] } } as unknown as Record<string, JbeamObject>;
    const r = on({ parts, anchors: { rw1r: [-0.5, 1, 0] }, held: [], home: { joints: [], without: [] } });
    expect(r.parts.m_s!.beams).toEqual([['id1:', 'id2:'], ['f_rdiff', 'rw1r']]);
    expect((r.parts.m_s!.nodes as unknown[]).length).toBe(2);
  });

  it('keeps a lamp on points its slot names by a formula', () => {
    const lamp = { variables: { $nodeRef: "$=$prefix..'rff1'", $nodeX: "$=$prefix..'none'", $place: "$=$offsetY" } };
    const parts = { s: { slotType: 'ax', slots2: [['name', 'allowTypes', 'denyTypes', 'default', 'description'], ['bulb', ['bulb'], [], '', 'Bulb', lamp]], nodes: [['id', 'posX', 'posY', 'posZ'], ['1rff1', 0, 1, 0]] } } as unknown as Record<string, JbeamObject>;
    const row = (on({ parts, anchors: {}, held: [], home: { joints: [], without: [] } }).parts.m_s!.slots2 as unknown[][])[1]!;
    expect(row[5]).toEqual({ variables: { $nodeRef: "$='f_'..$prefix..'rff1'", $nodeX: "$=$prefix..'none'", $place: '$=$offsetY' } });
  });

  it('is bolted on where it was moved, and where what held it has been taken away', () => {
    expect(on({ offset: [0, 0.1, 0] }).asInGame).toBeUndefined();
    expect(JSON.stringify(on({ offset: [0, 0.1, 0] }).parts.m_s!.beams)).not.toContain('19001000');
    const bare = on({ home: { joints: [{ node: 'fl2r', to: 'deleted' }], without: ['gone1'] } });
    expect(bare.asInGame).toBeUndefined();
    expect((bare.parts.m_s!.beams as unknown[]).filter((b) => Array.isArray(b) && b[0] === 'f_fl2r').length).toBeGreaterThan(2);
  });
});
