import { describe, expect, it } from 'vitest';
import type { JbeamObject } from '@shared/jbeam/parse';
import { correctOldTracks } from '@shared/suspension/track';
import { setTrack, setWheels, wheelLine } from '@shared/suspension/wheels';

describe('where a fitted suspension holds its wheels', () => {
  const hub: JbeamObject = {
    slotType: 'car_hub_F',
    nodes: [['id', 'posX', 'posY', 'posZ'], ['fw1l', 0.72, -1.3, 0.3], ['fw1ll', 0.62, -1.3, 0.3], ['fw1r', -0.72, -1.3, 0.3], ['fw1rr', -0.62, -1.3, 0.3]],
    pressureWheels: [
      ['name', 'hubGroup', 'group', 'node1:', 'node2:', 'nodeS', 'nodeArm:', 'wheelDir'],
      { hubRadius: 0.2 },
      ['FR', 'wheel_FR', 'tire_FR', 'fw1rr', 'fw1r', 9999, 'fh1r', -1],
      ['FL', 'wheel_FL', 'tire_FL', 'fw1ll', 'fw1l', 9999, 'fh1l', 1],
    ],
  };

  it('reads each side from the hub’s wheel rows, moved with the set', () => {
    const wheels = setWheels({ car_hub_F: hub }, [0, 0.1, 0.02]);
    const left = wheels.find((w) => w.side === 'L')!;
    const right = wheels.find((w) => w.side === 'R')!;
    expect(left.centre[0]).toBeCloseTo(0.67);
    expect(left.centre[1]).toBeCloseTo(-1.2);
    expect(left.centre[2]).toBeCloseTo(0.32);
    expect(right.centre[0]).toBeCloseTo(-0.67);
    expect(left.axis[0]).toBeCloseTo(1);
    expect(right.axis[0]).toBeCloseTo(-1);
  });

  it('falls back to the hub nodes by name when there are no wheel rows', () => {
    const noRows: JbeamObject = { slotType: 'x', nodes: [['id', 'posX', 'posY', 'posZ'], ['rw1l', 0.7, 1.2, 0.31], ['rw1r', -0.7, 1.2, 0.31], ['rx1l', 0.4, 1.2, 0.5]] };
    const wheels = setWheels({ x: noRows });
    expect(wheels.map((w) => w.side).sort()).toEqual(['L', 'R']);
    expect(wheels.find((w) => w.side === 'L')!.centre).toEqual([0.7, 1.2, 0.31]);
  });

  it('finds nothing in a set without hubs', () => {
    expect(setWheels({ a: { slotType: 'a', nodes: [['id', 'posX', 'posY', 'posZ'], ['fx1', 0, 0, 0]] } })).toEqual([]);
  });
});

describe('where a fitted suspension stands on the car', () => {
  it('is the middle between its wheels, moved as the set is: what the next one is put level with', () => {
    const hub = (z: number) => ({
      h: {
        nodes: [['id', 'posX', 'posY', 'posZ'], ['a1', -0.5, 1.2, z], ['a2', -0.7, 1.2, z], ['b1', 0.5, 1.2, z], ['b2', 0.7, 1.2, z]],
        pressureWheels: [['name', 'hubGroup', 'group', 'node1:', 'node2:', 'nodeS', 'nodeArm:', 'wheelDir'], ['RR', 'wheel_RR', 'tire_RR', 'a2', 'a1', 9999, 'a1', -1], ['RL', 'wheel_RL', 'tire_RL', 'b2', 'b1', 9999, 'b1', 1]],
      },
    }) as unknown as Record<string, JbeamObject>;
    const at = wheelLine(hub(0.325), [0.1, 0.05, 0.02])!;
    expect(at.map((v) => Math.round(v * 1000) / 1000)).toEqual([0.1, 1.25, 0.345]);
    expect(wheelLine({})).toBeNull();
  });
});

describe('a suspension on the game’s own wheels', () => {
  // The ETK I-Series' front, as the game has it: its wheel slot sits 0.235 m out, and the wheel part's hub nodes 0.33 and 0.60 m further.
  const etk: Record<string, JbeamObject> = {
    f: {
      slotType: 'f',
      slots2: [['name', 'allowTypes', 'denyTypes', 'default', 'description'], ['wheel_F_5', ['wheel_F_5'], [], 'wheel_19a_15x7_F', 'Front Wheels', { nodeOffset: { x: 0.235, y: -1.35, z: 0.305 } }]],
      pressureWheels: [['name', 'hubGroup', 'group', 'node1:', 'node2:', 'nodeS', 'nodeArm:', 'wheelDir'], ['FR', 'wheel_FR', 'tire_FR', 'fw1rr', 'fw1r', 9999, 'fh1r', -1], ['FL', 'wheel_FL', 'tire_FL', 'fw1ll', 'fw1l', 9999, 'fh1l', 1]],
    },
  };

  it('is as wide as a car, not as a pushchair', () => {
    expect(setTrack(etk)).toBeCloseTo(1.4, 2);
  });

  it('is put right in a project saved with the old measure, and the axle with it unless its width was typed in', () => {
    const axles = [
      { track: 0.77, fitted: { setId: 'etk', track: 0.77 }, alternates: [{ setId: 'other', track: 1.5 }] },
      { track: 1.52, fitted: { setId: 'etk', track: 0.77 } },
    ];
    const real = (id: string) => (id === 'etk' ? setTrack(etk) : 1.5);
    expect(correctOldTracks(axles, real)).toBe(2);
    expect(axles.map((a) => [a.track, a.fitted.track].map((x) => Math.round(x * 100) / 100))).toEqual([[1.4, 1.4], [1.52, 1.4]]);
    expect(correctOldTracks(axles, real)).toBe(0);
  });

  it('a three-wheeler’s one front wheel is on the centre line, where its slot moves it', () => {
    const parts = { f: { slots2: [['name', 'allowTypes', 'denyTypes', 'default', 'description'], ['wheel_F_3_3w', ['wheel_F_3_3w'], [], 'w', 'Front Wheel', { nodeMove: { x: 0, y: -1.096, z: 0.2407 } }]], pressureWheels: [['name', 'hubGroup', 'group', 'node1:', 'node2:', 'nodeS', 'nodeArm:', 'wheelDir'], ['F', 'wheel_F', 'tire_F', 'fw1l', 'fw1r', 9999, 'fh3', -1]] } } as never;
    expect(setWheels(parts)).toMatchObject([{ centre: [0, -1.096, 0.2407], axis: [1, 0, 0], exact: false, hubGroup: 'wheel_F' }]);
    expect(setTrack(parts)).toBeNull();
  });
});
