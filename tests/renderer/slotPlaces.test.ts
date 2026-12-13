import { describe, expect, it } from 'vitest';
import { fromAbove } from '../../src/ingame/ownSets';
import type { JbeamObject } from '../../src/shared/jbeam/parse';
import { bakeSlotOffsets, PLACED } from '../../src/shared/suspension/slotPlaces';

const nodes = (...rows: [string, number, number, number][]) => [['id', 'posX', 'posY', 'posZ'], ...rows];
const slots = (...rows: unknown[][]) => [['name', 'allowTypes', 'denyTypes', 'default', 'description'], ...rows] as never;
const at = (part: JbeamObject, id: string) => ((part.nodes as unknown[][]).find((r) => Array.isArray(r) && r[0] === id) ?? []).slice(1, 4);

describe('where slots put their parts', () => {
  it('moves an axle back with the frame, its wheel with it, points, meshes and lamps (the MD-Series)', () => {
    const out = bakeSlotOffsets({
      axle: {
        slotType: 'axle',
        [PLACED]: { nodeMove: { x: 0, y: 1.13, z: 0 } },
        nodes: nodes(['ax1', 0.5, 1.84, 0.5]),
        flexbodies: [['mesh', '[group]:', 'nonFlexMaterials'], ['axle_mesh', ['axle']], ['hub_mesh', ['axle'], [], { pos: { x: -1, y: 1.84, z: 0.5 }, rot: { x: 0, y: 0, z: 180 } }]],
        props: [['func', 'mesh'], ['brake', 'SPOTLIGHT', { baseTranslationGlobal: { x: 0.4, y: 2, z: 1 } }]],
        slots2: slots(['wheel_x', ['wheel_x'], [], 'wheel', 'Wheels', { nodeOffset: { x: -0.1, y: 1.84, z: 0.5 } }]),
      },
      wheel: { slotType: 'wheel_x', nodes: nodes(['dw1l', 0.53, 0, 0], ['dw1r', -0.53, 0, 0]) },
      wheel_b: { slotType: 'wheel_x', nodes: nodes(['dw1l', 0.6, 0, 0]) },
    });
    expect(at(out.axle!, 'ax1')).toEqual([0.5, 2.97, 0.5]);
    expect(at(out.wheel!, 'dw1l')).toEqual([0.43, 2.97, 0.5]);
    expect(at(out.wheel!, 'dw1r')).toEqual([-0.43, 2.97, 0.5]);
    // The one to swap it for as well.
    expect(at(out.wheel_b!, 'dw1l')).toEqual([0.5, 2.97, 0.5]);
    expect((out.axle!.flexbodies as unknown[])[1]).toEqual(['axle_mesh', ['axle'], [], { pos: { x: 0, y: 1.13, z: 0 } }]);
    expect((out.axle!.flexbodies as unknown[][])[2]![3]).toMatchObject({ pos: { x: -1, y: 2.97, z: 0.5 } });
    expect((out.axle!.props as unknown[][])[1]![2]).toEqual({ baseTranslationGlobal: { x: 0.4, y: 3.13, z: 1 } });
    expect(out.axle).not.toHaveProperty(PLACED);
    expect(JSON.stringify(out.axle!.slots2)).not.toContain('nodeOffset');
    expect(bakeSlotOffsets(out)).toEqual(out);
  });

  it('lets a slot further down replace the one above, as the game does, and a part say it stays', () => {
    const out = bakeSlotOffsets({
      a: { slotType: 'a', slots2: slots(['b', ['b'], [], 'b', 'B', { nodeOffset: { x: 0, y: 1, z: 0 } }]) },
      b: { slotType: 'b', nodes: [['id', 'posX', 'posY', 'posZ'], ['b1', 0, 0, 0], { nodeOffset: '' }, ['b2', 0, 0, 0]], slots2: slots(['c', ['c'], [], 'c', 'C', { nodeOffset: { x: 0, y: 5, z: 0 } }], ['d', ['d'], [], 'd', 'D']) },
      c: { slotType: 'c', nodes: nodes(['c1', 0, 0, 0]) },
      d: { slotType: 'd', nodes: nodes(['d1', 0, 0, 0]) },
    });
    expect([at(out.b!, 'b1'), at(out.b!, 'b2'), at(out.c!, 'c1'), at(out.d!, 'd1')].map((p) => p[1])).toEqual([1, 0, 5, 1]);
  });

  it('leaves the game to place a part that fits several slots, with what was handed down written out', () => {
    const out = bakeSlotOffsets({
      a: { slotType: 'a', [PLACED]: { nodeMove: { x: 0, y: 2, z: 0 } }, slots2: slots(['bulb_L', ['bulb'], [], 'bulb', 'Left', { nodeOffset: { x: 0, y: 1, z: 0 } }], ['bulb_R', ['bulb'], [], 'bulb', 'Right', { nodeOffset: { x: 0, y: 3, z: 0 } }], ['game_wheel', ['wheel_F_5'], [], 'steelwheel', 'Wheels']) },
      bulb: { slotType: 'bulb', nodes: nodes(['q', 0, 0, 0]) },
    });
    expect(at(out.bulb!, 'q')).toEqual([0, 0, 0]);
    const rows = out.a!.slots2 as unknown[][];
    expect(rows[1]![5]).toEqual({ nodeOffset: { x: 0, y: 1, z: 0 }, nodeMove: { x: 0, y: 2, z: 0 } });
    expect(rows[3]![5]).toEqual({ nodeMove: { x: 0, y: 2, z: 0 } });
  });

  it('asks the game what the slots above a set do, and the components it reads of other parts', async () => {
    const parts: Record<string, JbeamObject> = {
      truck: { slotType: 'main', slots2: slots(['frame', ['frame'], [], 'frame', 'Frame', { nodeOffset: { x: 0, y: 9, z: 0 } }]) },
      frame: { slotType: 'frame', slots2: slots(['axle', ['axle'], [], 'axle', 'Axle', { nodeMove: { x: 0, y: '$=1.1+$components.gap', z: 0 }, nodeOffset: '' }]) },
      axle: { slotType: 'axle', nodes: [['id', 'posX'], ['a', '$=$components.dually.inner+1']], components: { own: { x: 1 } } },
    };
    const asked: { exprs: string[] }[] = [];
    const lua = ((_c: string, req: { scopes: { exprs: string[] }[] }) => {
      asked.push(...req.scopes);
      return Promise.resolve(req.scopes.map((s) => s.exprs.map((e) => (e.includes('gap') ? [1.13] : e.includes('inner') ? [0.2] : []))));
    }) as never;
    const car = { main: 'truck', tree: [{ part: 'frame', slot: 'frame', path: '/frame/', parent: 'truck' }, { part: 'axle', slot: 'axle', path: '/frame/axle/', parent: 'frame' }] } as never;
    expect(await fromAbove(lua, car, [{ path: '/frame/axle/', parts: [parts.axle!] }], (n) => parts[n])).toEqual([{ place: { nodeMove: { x: 0, y: 1.13, z: 0 } }, components: { dually: { inner: 0.2 } } }]);
    expect(asked.at(-1)!.exprs).toEqual(['$=$components.dually.inner']);
  });
});
