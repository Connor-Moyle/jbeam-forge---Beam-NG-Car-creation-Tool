import { describe, expect, it } from 'vitest';
import { indexDae, meshSources, subsetDae } from '@shared/beamng/cutSets';
import { placingMatrix, turnedOffset, turnOf } from '@shared/jbeam/placing';
import { meshCopies } from '../../src/ingame/ownSets';
import { plateEnd, platesOf } from '../../src/ingame/currentCar';

const apply = (m: number[], [x, y, z]: number[]) => [0, 1, 2].map((r) => m[r * 4]! * x! + m[r * 4 + 1]! * y! + m[r * 4 + 2]! * z! + m[r * 4 + 3]!);
const near = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6));

describe('where a flexbody row puts its mesh', () => {
  it('turns about its own Y, then X, then Z, then moves', () => {
    near(apply(placingMatrix({ pos: [1, 2, 3], rot: [0, 0, 180] }), [1, 0, 0]), [0, 2, 3]);
    near(apply(placingMatrix({ rot: [90, 0, 0] }), [0, 1, 0]), [0, 0, 1]);
    // Y first: x goes to -z; X by 90 takes that to +y; Z by 90 to -x.
    near(apply(placingMatrix({ rot: [90, 90, 90] }), [1, 0, 0]), [-1, 0, 0]);
    near(apply(placingMatrix({ pos: [0, 0, 1], scale: [2, 1, 1] }), [1, 1, 0]), [2, 1, 1]);
  });

  it('makes up for a move the row turns: a right hub 180° round ends up moved as the left one', () => {
    const offset = [0.1, -0.4, 0.05] as const;
    const gain = turnedOffset({ rot: { x: 0, y: 0, z: 180 } }, offset)!;
    const m = turnOf([0, 0, 180]);
    // turned(v + offset) + pos + gain = turned(v) + pos + offset, whatever v is
    near(m.map((r, i) => r[0] * offset[0] + r[1] * offset[1] + r[2] * offset[2] + gain[i]!), offset);
    expect(turnedOffset({ rot: { x: 0, y: 0, z: 0 } }, offset)).toBeNull();
    expect(turnedOffset({}, offset)).toBeNull();
    expect(turnedOffset({ rot: { x: '$a' } }, offset)).toBeNull();
  });
});

describe('a driven car’s placed meshes', () => {
  const dae = indexDae('<asset></asset><geometry id="hub-mesh">g</geometry><library_visual_scenes><node id="hub" name="hub" type="NODE"><matrix>1 0 0 0</matrix><instance_geometry url="#hub-mesh"/></node></library_visual_scenes>');
  const car = { flexbodies: [{ mesh: 'hub' }, { mesh: 'hubD', of: 'hub', pos: [1, 2, 3] as [number, number, number], rot: false as const, scale: false as const }] };

  it('are meshes of their own, put before whatever places the node already, with the geometry in the file once', () => {
    const copies = meshCopies(car);
    expect([...copies]).toEqual([['hubD', { of: 'hub', pos: [1, 2, 3] }]]);
    const out = subsetDae(meshSources(['hub', 'hubD'], (m) => (dae.nodes.has(copies.get(m)?.of ?? m) ? dae : undefined)), '1 1 1', undefined, copies)!;
    expect(out.match(/<geometry id=/g)).toHaveLength(1);
    expect(out).toContain('<node id="hub" name="hub"');
    expect(out).toContain('<node id="hub__hubD" name="hubD" type="NODE"><matrix sid="placed">1 0 0 1 0 1 0 2 0 0 1 3 0 0 0 1</matrix><matrix>');
  });

  it('licence plates become plates, the long ones as long ones; a plate at an angle stays a mesh', () => {
    const at = (mesh: string, rot: [number, number, number] | false, extra = {}) => ({ mesh, part: 'bumper', pos: [0, 2, 0.5] as [number, number, number], rot, ...extra });
    const front = at('licenseplate', [-1, 0, 0]);
    const rear = at('licenseplateD', [5, 0, 180], { of: 'licenseplate-52-11-r2' });
    expect(platesOf({ flexbodies: [front, rear] }, () => 'p')).toEqual({ front: { partId: 'p', pos: [0, 2, 0.5], tilt: -1 }, rear: { partId: 'p', pos: [0, 2, 0.5], tilt: 5, mesh: 'licenseplate-52-11-r2' } });
    expect(plateEnd(at('licenseplate', [0, 0, 90]))).toBeNull();
    expect(plateEnd(at('platelights', false))).toBeNull();
  });
});
