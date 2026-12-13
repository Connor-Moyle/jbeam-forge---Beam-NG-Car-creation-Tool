import { describe, expect, it } from 'vitest';
import { suspensionRoots } from '@shared/beamng/cutSets';
import type { JbeamObject } from '@shared/jbeam/parse';

const part = (slotType: string, ...slots: string[]) => ({ slotType, slots: [['type', 'default', 'description'], ...slots.map((s) => [s, s, s])] }) as unknown as JbeamObject;

describe('which parts are a whole suspension', () => {
  const semiFront = part('us_semi_axle_F', 'us_semi_steering', 'us_semi_spring_F', 'us_semi_hubs_F_1');
  const tandem = part('us_semi_suspension_R_tandem', 'semi_wbeam_axles');
  const tandemAxles = part('semi_wbeam_axles', 'us_semi_hubs_R_1');
  const diff = part('car_axle_diff_R', 'car_hub_R');
  const shafts = part('car_axle_F', 'car_brake_F');
  const is = suspensionRoots([semiFront, tandem, tandemAxles, diff, shafts]);
  it('is one by name, or an axle the hubs hang on', () => {
    expect(is(tandem)).toBe(true);
    expect(is(semiFront)).toBe(true);
  });
  it('is not a piece of one, a differential, or an axle without hubs', () => {
    expect(is(tandemAxles)).toBe(false);
    expect(is(diff)).toBe(false);
    expect(is(shafts)).toBe(false);
  });
});

describe('a car with no suspension part of its own', () => {
  const hub = { ...part('atv_wheelhub_FR', 'atv_wheel_F'), pressureWheels: [['name']], nodes: [['id']] } as unknown as JbeamObject;
  const holder = part('atv_axlehubs', 'atv_wheelhub_FR');
  const others = part('van_suspension_F', 'van_brake_F');
  it('has its wheel hubs as the running gear', () => {
    const is = suspensionRoots([hub, holder, others], [hub, holder]);
    expect([is(hub), is(holder)]).toEqual([true, false]);
  });
  it('only when there really is none', () => {
    const own = [hub, holder, part('atv_frame', 'van_suspension_F')];
    expect(suspensionRoots([...own, others], own)(hub)).toBe(false);
  });
});

describe('a car whose wheels sit straight on its axles (the city bus)', () => {
  const axle = { ...part('bus_axle_F', 'bus_wheeldata_F'), nodes: [['id']] } as unknown as JbeamObject;
  const wheels = { ...part('bus_wheeldata_F', ''), pressureWheels: [['name']] } as unknown as JbeamObject;
  it('has its axles as the running gear', () => {
    const own = [axle, wheels, part('bus_frame', 'bus_axle_F')];
    const is = suspensionRoots(own, own);
    expect([is(axle), is(wheels)]).toEqual([true, false]);
  });
});
