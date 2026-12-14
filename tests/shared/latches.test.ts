import { describe, expect, it } from 'vitest';
import { buildHinge } from '../../src/shared/hinges/build';
import { HINGE_DEFAULTS, type Hinge } from '../../src/shared/hinges/schema';
import { openingMove } from '../../src/shared/hinges/struts';
import { limiterBound } from '../../src/shared/hinges/geometry';
import { fittedTo, latchSaid, recoverHinge } from '../../src/shared/ingame/latches';
import { beamPhysics } from '../../src/shared/proxy/beamValues';
import type { StructBeam, StructNode } from '../../src/shared/project/schema';

/** What the game has of a hinged part (nodes, beams with their values, the latch's two nodes) read back into a hinge. */

type P = [number, number, number];
const n = (id: string, partId: string, pos: P): StructNode => ({ id, partId, pos, weight: 1 });
const TYPES = { NORMAL: '|NORMAL', BOUNDED: '|BOUNDED', SUPPORT: '|SUPPORT' } as const;

function asTheGameHasIt(hinge: Hinge, part: StructNode[], body: StructNode[]) {
  const built = buildHinge({ nodes: [...part, ...body], beams: [] }, hinge, part, body, hinge.partId[0]!);
  const nodes = [...part, ...body, ...built.nodes] as StructNode[];
  const at = new Map(nodes.map((x) => [x.id, x.pos]));
  const beams: StructBeam[] = built.beams.map((b) => {
    const bound = b.kind === 'limit' ? limiterBound(at.get(b.id1)!, at.get(b.id2)!, hinge.axis, hinge.openAngle * hinge.direction) : 1;
    const v = beamPhysics(b.kind, 'panel_metal', 'bolted', 'x', hinge, bound);
    return { id1: b.id1, id2: b.id2, partId: b.partId, kind: 'edge', options: { beamSpring: v.beamSpring, ...(v.beamType ? { beamType: TYPES[v.beamType], beamPrecompression: b.kind === 'strut' ? 2 : (v.precompression ?? 1), beamLongBound: v.longBound ?? 1 } : {}) } };
  });
  return { built, nodes, beams };
}

describe('hinges of a car opened from the game', () => {
  const body = [n('b1', 'body', [0.7, -1, 0.3]), n('b2', 'body', [0.7, -1, 0.9]), n('b3', 'body', [0.6, -1.1, 0.6]), n('b4', 'body', [0.74, 0.47, 0.81]), n('b5', 'body', [0.74, 0.47, 0.4]), n('b6', 'body', [0.5, 0.4, 0.6]), n('b7', 'body', [0.88, 0.32, 0.62]), n('b8', 'body', [0.35, -0.5, 0.6])];
  const door = [n('a', 'door', [0.8, -0.9, 0.3]), n('b', 'door', [0.8, -0.9, 0.9]), n('c', 'door', [0.8, 0.3, 0.3]), n('d', 'door', [0.8, 0.3, 0.9]), n('e', 'door', [0.8, -0.3, 0.6])];

  it.each([1, -1])('a door (side %s): its line, way and angle, and what each beam does', (side) => {
    const flip = (list: StructNode[]) => list.map((x) => ({ ...x, pos: [x.pos[0] * side, x.pos[1], x.pos[2]] as P }));
    const hinge: Hinge = { id: 'h', partId: 'door', handles: [], action: 'door_FL', ...HINGE_DEFAULTS, axis: [[0.8 * side, -0.95, 0.3], [0.8 * side, -0.95, 0.9]], direction: 1, openAngle: 70, latch: [0.8 * side, 0.32, 0.7] };
    hinge.direction = openingMove(hinge.latch!, hinge)[0] * side > 0 ? 1 : -1;
    const { built, nodes, beams } = asTheGameHasIt(hinge, flip(door), flip(body));
    const latch = { name: 'door_FL_coupler', part: 'door', id1: built.ids.latchBody!, id2: built.ids.latchPart!, strength: 35_000 };
    const r = recoverHinge({ id: 'door', taxonomyId: 'door', position: 'FL' }, latch, nodes, beams);
    expect(r.hinge).not.toBeNull();
    expect(r.hinge!.latchNodes).toEqual([built.ids.latchBody, built.ids.latchPart]);
    // Same line, whichever end comes first, so it still swings outwards.
    expect(openingMove(hinge.latch!, r.hinge!)[0] * side).toBeGreaterThan(0.5);
    expect(Math.abs(r.hinge!.openAngle - 70)).toBeLessThanOrEqual(2);
    const kinds = built.beams.map((b) => b.kind);
    r.kinds.forEach((kind, i) => expect(kind, `${beams[i]!.id1}-${beams[i]!.id2}`).toBe(kinds[i]));
    for (const kind of ['hinge', 'limit', 'popopen'] as const) if (kinds.includes(kind)) expect([...r.kinds.values()], kind).toContain(kind);
  });

  it('what is fitted to a door moves with it, and doesn’t stand in for the car', () => {
    const hinge: Hinge = { id: 'h', partId: 'door', handles: [], action: 'door_FL', ...HINGE_DEFAULTS, axis: [[0.8, -0.95, 0.3], [0.8, -0.95, 0.9]], direction: 1, openAngle: 70, latch: [0.8, 0.32, 0.7] };
    hinge.direction = openingMove(hinge.latch!, hinge)[0] > 0 ? 1 : -1;
    const { built, nodes, beams } = asTheGameHasIt(hinge, door, body);
    const glass = [n('g1', 'glass', [0.6, 0.35, 1.3]), n('g2', 'glass', [0.6, -0.7, 1.3])];
    const ties: StructBeam[] = glass.flatMap((g) => ['b', 'd', 'e'].map((id) => ({ id1: id, id2: g.id, partId: 'glass', kind: 'edge' as const, options: { beamSpring: 400_000 } })));
    const latch = { name: 'x', part: 'door', id1: built.ids.latchBody!, id2: built.ids.latchPart! };
    const r = recoverHinge({ id: 'door', taxonomyId: 'door', position: 'FL' }, latch, [...nodes, ...glass], [...beams, ...ties], new Set(['door', 'glass']));
    for (const p of r.hinge!.axis) expect(p[1]).toBeCloseTo(-0.95, 1);
  });

  it('reads what is fitted to what from the game’s slots, past a slot with nothing of its own', () => {
    const on = fittedTo({ body: '/body/body', door: '/body/door_FL/door', mirror: '/body/door_FL/mirror_L/mirror', tire: '/body/susp_F/wheel_F/tire_F/tire', rim: '/body/susp_F/wheel_F/rim' });
    expect(Object.fromEntries(on)).toEqual({ door: 'body', mirror: 'door', tire: 'rim', rim: 'body' });
  });

  it('a part whose hinge line can’t be told is held shut, with nothing left to push it open', () => {
    const nodes = [...door, ...body, n('lt', 'door', [0.8, 0.32, 0.7]), n('lb', 'body', [0.8, 0.32, 0.7])];
    const beams: StructBeam[] = [
      { id1: 'lt', id2: 'c', partId: 'door', kind: 'edge' },
      { id1: 'lb', id2: 'b4', partId: 'door', kind: 'edge' },
      { id1: 'b7', id2: 'd', partId: 'door', kind: 'edge', options: { beamType: '|SUPPORT', beamPrecompression: 1.02, beamSpring: 7500 } },
    ];
    const r = recoverHinge({ id: 'door', taxonomyId: 'door', position: 'FL' }, { name: 'x', part: 'door', id1: 'lb', id2: 'lt' }, nodes, beams);
    expect(r.hinge).toBeNull();
    expect([...r.drop]).toEqual([2]);
    expect(r.weld.length).toBe(4);
    expect(r.weld.every((w) => w.id1 === 'lt' && w.id2.startsWith('b'))).toBe(true);
  });
});

describe('two doors whose side nobody said', () => {
  it.each([[1, 'door_L'], [-1, 'door_R']] as const)('side %s opens with %s, not both with one latch', (side, action) => {
    const body = [n('b1', 'body', [0.7, -1, 0.3]), n('b2', 'body', [0.7, -1, 0.9]), n('b3', 'body', [0.6, -1.1, 0.6]), n('b4', 'body', [0.74, 0.47, 0.81]), n('b5', 'body', [0.74, 0.47, 0.4]), n('b6', 'body', [0.5, 0.4, 0.6]), n('b7', 'body', [0.88, 0.32, 0.62]), n('b8', 'body', [0.35, -0.5, 0.6])];
    const door = [n('a', 'door', [0.8, -0.9, 0.3]), n('b', 'door', [0.8, -0.9, 0.9]), n('c', 'door', [0.8, 0.3, 0.3]), n('d', 'door', [0.8, 0.3, 0.9]), n('e', 'door', [0.8, -0.3, 0.6])];
    const flip = (list: StructNode[]) => list.map((x) => ({ ...x, pos: [x.pos[0] * side, x.pos[1], x.pos[2]] as P }));
    const hinge: Hinge = { id: 'h', partId: 'door', handles: [], action: 'door_FL', ...HINGE_DEFAULTS, axis: [[0.8 * side, -0.95, 0.3], [0.8 * side, -0.95, 0.9]], direction: 1, openAngle: 70, latch: [0.8 * side, 0.32, 0.7] };
    const { built, nodes, beams } = asTheGameHasIt(hinge, flip(door), flip(body));
    const r = recoverHinge({ id: 'door', taxonomyId: 'door', position: null }, { name: 'x', part: 'door', id1: built.ids.latchBody!, id2: built.ids.latchPart! }, nodes, beams);
    expect(r.hinge?.action).toBe(action);
  });

  it('reads what a latch says of its own sounds and reach', () => {
    const section = { couplerNodes: [['cid1', 'cid2', 'autoCouplingStrength', 'autoCouplingRadius', 'autoCouplingLockRadius', 'autoCouplingSpeed', 'couplingStartRadius', 'breakGroup'], ['d1', 'b1', 35000, 0.02, 0.005, 0.2, 0.2, 'door']], attachSoundEvent: 'event:>Vehicle>Latches>Door>modern_08_close', attachSoundVolume: 1, openForceMagnitude: 250 };
    expect(latchSaid(section, ['b1', 'd1'])).toEqual({ first: 'd1', attachSoundEvent: 'event:>Vehicle>Latches>Door>modern_08_close', attachSoundVolume: 1, reach: [0.02, 0.005, 0.2, 0.2] });
    // A sunroof holds on both sides.
    expect(latchSaid({ couplerNodes: [...section.couplerNodes, ['d2', 'b2', 40000, 0.02, 0.005, 0.2, 0.2, 'door']] }, ['d1', 'b1'])?.pairs).toEqual([{ nodes: ['d2', 'b2'], strength: 40000 }]);
    expect(latchSaid(undefined, [])).toBeUndefined();
    // The "nine"'s hood side: pushed between points of its own, and only once the other side is let go.
    const side = {
      couplerNodes: [['cid1', 'cid2', 'autoCouplingStrength', 'autoCouplingRadius', 'autoCouplingLockRadius', 'autoCouplingSpeed', 'couplingStartRadius', 'breakGroup'], ['hrt1r', 'f3ur', 15000, 0.2, 0.005, 0.2, 0.1, 'x', { forceCid1: 'h2rrrrr', forceCid2: 'h2rrrr' }], ['hrt2r', 'f5ur', 15000, 0.2, 0.005, 0.2, 0.1, 'x', { forceCid1: 'f4ur' }]],
      openForceConditions: [['advancedCouplerControlName', 'requiredStates'], ['hoodLCoupler', ['detached']]],
    };
    expect(latchSaid(side, ['f3ur', 'hrt1r'])).toEqual({ first: 'hrt1r', reach: [0.2, 0.005, 0.2, 0.1], force: ['h2rrrrr', 'h2rrrr'], openWhen: [{ latch: 'hoodLCoupler', states: ['detached'] }], pairs: [{ nodes: ['hrt2r', 'f5ur'], strength: 15000, force: ['f4ur', 'f5ur'] }] });
  });
});
