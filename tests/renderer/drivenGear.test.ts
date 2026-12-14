import { describe, expect, it } from 'vitest';
import { cutCarSets, cutDrivenCar, readShared, sayDrag, withoutPoints } from '../../src/ingame/ownSets';
import type { JbeamObject } from '../../src/shared/jbeam/parse';
import { gameVehicle, type GameVehicle } from '../../src/ingame/platform';

/** A truck whose axles and brakes are shared: defined in common's folder, not its own (as the pickup's are). */
const node = (name: string) => `<node id="${name}" name="${name}" type="NODE"><instance_geometry url="#${name}-mesh"><bind_material><technique_common><instance_material symbol="m" target="#steel-material"/></technique_common></bind_material></instance_geometry></node>`;
const dae = (...names: string[]) => `<?xml version="1.0"?><COLLADA><asset><unit name="meter" meter="1"/><up_axis>Z_UP</up_axis></asset><library_geometries>${names.map((n) => `<geometry id="${n}-mesh" name="${n}"><mesh>M</mesh></geometry>`).join('\n')}</library_geometries><library_visual_scenes><visual_scene id="Scene">${names.map(node).join('\n')}</visual_scene></library_visual_scenes></COLLADA>`;
const flex = (...meshes: string[]) => [['mesh', '[group]:', 'nonFlexMaterials'], ...meshes.map((m) => [m, ['g']])];

const files: Record<string, string> = {
  '/vehicles/truck/truck.jbeam': JSON.stringify({
    truck_frame: {
      information: { name: 'Frame' }, slotType: 'main',
      slots2: [['name', 'allowTypes', 'denyTypes', 'default', 'description'], ['truck_suspension_R', ['truck_suspension_R'], [], 'truck_axle_R', 'Rear'], ['truck_engine', ['truck_engine'], [], 'truck_v8', 'Engine']],
      nodes: [['id', 'posX', 'posY', 'posZ'], ['f1', 0.5, 1, 0.5], ['f2', -0.5, 1, 0.5]], beams: [['id1:', 'id2:'], ['f1', 'f2']], flexbodies: flex('truck_body'),
    },
  }),
  '/vehicles/common/truck/axle.jbeam': JSON.stringify({
    truck_axle_R: { information: { name: 'Leaf axle' }, slotType: 'truck_suspension_R', nodes: [['id', 'posX', 'posY', 'posZ'], ['ax1', 0.7, 1.3, 0.35], ['ax2', -0.7, 1.3, 0.35]], beams: [['id1:', 'id2:'], ['ax1', 'ax2'], ['ax1', 'f1']], flexbodies: flex('truck_axle', 'brake_disc') },
    other_axle_R: { information: { name: 'Someone else’s' }, slotType: 'van_suspension_R', nodes: [['id', 'posX', 'posY', 'posZ'], ['ax1', 0, 0, 0]], flexbodies: flex('truck_axle') },
  }),
  '/vehicles/common/engines/v8.jbeam': JSON.stringify({ truck_v8: { information: { name: 'V8' }, slotType: 'truck_engine', powertrain: [['type', 'name', 'inputName', 'inputIndex'], ['combustionEngine', 'mainEngine', 'dummy', 0]], mainEngine: { torque: [['rpm', 'torque'], [0, 0], [1000, 300], [4000, 350]] }, nodes: [['id', 'posX', 'posY', 'posZ'], ['e1', 0, -1, 0.6]], beams: [['id1:', 'id2:'], ['e1', 'f1']], flexbodies: flex('v8_block') } }),
  '/vehicles/truck/truck.dae': dae('truck_body', 'truck_spare'),
  '/vehicles/common/disc_brakes.dae': dae('brake_disc', 'v8_block'),
  '/vehicles/common/truck/truck_common.DAE': dae('truck_axle'),
};

const game = () => {
  const written = new Map<string, string>();
  const lua = (channel: string, req: { path?: string; paths?: string[]; dir?: string; pattern?: string; depth?: number; files?: { path: string; text: string }[] } = {}) => {
    const read = (p: string) => written.get(p) ?? files[p];
    if (channel === 'fs:read') return read(req.path!) !== undefined ? Promise.resolve(read(req.path!)) : Promise.reject(new Error(`no ${req.path}`));
    if (channel === 'fs:readMany') return Promise.resolve(req.paths!.map((p) => read(p) ?? false));
    if (channel === 'fs:list') return Promise.resolve(Object.keys(files).filter((p) => p.startsWith(req.dir!) && p.toLowerCase().endsWith(req.pattern!.slice(1)) && (req.depth === -1 || !p.slice(req.dir!.length).includes('/'))));
    if (channel === 'fs:writeMany') {
      for (const f of req.files!) written.set(f.path, f.text);
      return Promise.resolve(null);
    }
    return Promise.reject(new Error(channel));
  };
  return { lua: lua as unknown as Parameters<typeof cutDrivenCar>[0], written };
};

const car = (parts: { slot: string; path: string; part: string; parent: string }[]) =>
  gameVehicle({
    id: 1, model: 'truck', dir: '/vehicles/truck/', config: {}, jbeamFiles: ['/vehicles/truck/truck.jbeam'], models: ['/vehicles/truck/truck.dae'], nodes: [], beams: [], tris: [], latches: [], paths: {}, tree: parts,
    flexbodies: [{ mesh: 'truck_body', part: 'truck_frame' }, { mesh: 'truck_axle', part: 'truck_axle_R' }],
  } as unknown as GameVehicle)!;

describe('the driven car’s running gear', () => {
  const tree = [{ slot: 'truck_suspension_R', path: '/truck_suspension_R/', part: 'truck_axle_R', parent: 'truck_frame' }, { slot: 'truck_engine', path: '/truck_engine/', part: 'truck_v8', parent: 'truck_frame' }];

  it('finds an axle the game keeps with its shared parts, and the models it draws there', async () => {
    const { lua, written } = game();
    const { gear, model } = await cutDrivenCar(lua, car(tree), 'now');
    expect(gear!.sets.map((s) => [s.kind, s.set.part])).toEqual([['suspension', 'truck_axle_R'], ['engine', 'truck_v8']]);
    expect([...gear!.parts].sort()).toEqual(['truck_axle_R', 'truck_v8']);
    const axle = [...written].find(([p]) => /truck_axle_R.*\.dae$/.test(p))![1];
    expect(axle).toContain('name="truck_axle"');
    expect(axle).toContain('name="brake_disc"');
    // The car's own model: what it draws, without what went with the axle or isn't on it.
    expect(written.get(model!)).toContain('name="truck_body"');
    expect(written.get(model!)).not.toMatch(/truck_spare|truck_axle/);
  });

  it('a car with no suspension to cut still gives its model', async () => {
    const { lua } = game();
    const { gear, model } = await cutDrivenCar(lua, car([tree[1]!]), 'now');
    expect(gear).toBeNull();
    expect(model).toMatch(/truck\.dae$/);
  });

  it('leaves out of a set the points the body says last', () => {
    const parts: Record<string, JbeamObject> = { arm: { nodes: [['id', 'posX', 'posY', 'posZ'], { nodeWeight: 4.6 }, ['f9l', 0.4, 1.1, 0.5], ['rx1l', 0, 1.5, 0.3]] }, other: { beams: [] } };
    expect(withoutPoints(parts, new Set(['f9l', 'f1']))).toEqual(['f9l']);
    expect(parts.arm!.nodes).toEqual([['id', 'posX', 'posY', 'posZ'], { nodeWeight: 4.6 }, ['rx1l', 0, 1.5, 0.3]]);
  });

  it('its first triangles keep the drag they had in the car, where the part says none', () => {
    const H = ['id1:', 'id2:', 'id3:'];
    const parts = { hub: { triangles: [H, ['a', 'b', 'c'], { dragCoef: 5 }, ['b', 'c', 'd']] }, said: { triangles: [H, { dragCoef: 3 }, ['a', 'b', 'c']] }, unknown: { triangles: [H, ['x', 'y', 'z']] } };
    sayDrag(parts, [['c', 'a', 'b', 'hub', { dragCoef: 0 }], ['a', 'b', 'c', 'said', { dragCoef: 3 }]]);
    expect(parts.hub.triangles.slice(0, 3)).toEqual([H, { dragCoef: 0 }, ['a', 'b', 'c']]);
    expect(parts.said.triangles).toHaveLength(3);
    expect(parts.unknown.triangles).toHaveLength(2);
  });
});

describe('parts taken from a car that isn’t being driven', () => {
  it('cuts every suspension and engine it has, and leaves those already there', async () => {
    const { lua, written } = game();
    const truck = { model: 'truck', dir: '/vehicles/truck/', name: 'Gavril Truck', brand: 'Gavril', type: 'Truck' };
    expect(await cutCarSets(lua, truck, await readShared(lua))).toBe(2);
    const sets = [...written].filter(([p]) => p.endsWith('set.json')).map(([p, t]) => [p.split('/').at(-2), (JSON.parse(t) as { kind: string }).kind]);
    expect(sets.sort()).toEqual([['truck_axle_R', 'suspension'], ['truck_v8', 'engine']]);
    expect([...written].find(([p]) => /truck_v8.*\.dae$/.test(p))![1]).toContain('name="v8_block"');
    for (const [p, t] of written) files[p] = t;
    expect(await cutCarSets(lua, truck, await readShared(lua))).toBe(0);
    for (const p of written.keys()) delete files[p];
  });
});
