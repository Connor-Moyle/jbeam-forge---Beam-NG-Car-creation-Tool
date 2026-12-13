import { describe, expect, it } from 'vitest';
import type { JbeamObject } from '../../src/shared/jbeam/parse';
import { planDrivetrain } from '../../src/shared/powertrain/drivetrain';

const H = ['type', 'name', 'inputName', 'inputIndex'];
const ENGINE: Record<string, JbeamObject> = { eng: { powertrain: [H, ['combustionEngine', 'mainEngine', 'dummy', 0]] } };
/** The Gavril pickup's automatic with its four-wheel-drive transfer case: the rear output always on, the front one switched. */
const BOX: Record<string, JbeamObject> = {
  box: { powertrain: [H, ['torqueConverter', 'torqueConverter', 'mainEngine', 1], ['automaticGearbox', 'gearbox', 'torqueConverter', 1]] },
  transfer: {
    powertrain: [
      H,
      ['rangeBox', 'rangebox', 'gearbox', 1],
      ['differential', 'transfercase', 'rangebox', 1, { diffType: 'locked' }],
      ['shaft', 'transfercase_F', 'transfercase', 2, { canDisconnect: true }],
    ],
  },
};
/** Its front suspension, which reaches the transfer case's front output by name… */
const FRONT: Record<string, JbeamObject> = {
  shaft: { powertrain: [H, ['shaft', 'driveshaft_F', 'transfercase_F', 1]] },
  diff: { powertrain: [H, ['differential', 'differential_F', 'driveshaft_F', 1], ['shaft', 'wheelaxleFL', 'differential_F', 1, { connectedWheel: 'FL' }], ['shaft', 'wheelaxleFR', 'differential_F', 2, { connectedWheel: 'FR' }]] },
};
/** …and its rear axle, whose drive shaft was a part of the frame and stayed behind. */
const REAR: Record<string, JbeamObject> = {
  diff: { powertrain: [H, ['differential', 'differential_R', 'driveshaft', 1], ['shaft', 'wheelaxleRL', 'differential_R', 1, { connectedWheel: 'RL' }], ['shaft', 'wheelaxleRR', 'differential_R', 2, { connectedWheel: 'RR' }]] },
};

describe('a gearbox that brings its own transfer case', () => {
  const plan = planDrivetrain({ engine: ENGINE, gearbox: BOX, axles: [{ index: 0, name: 'Front axle', y: -1.5, parts: FRONT }, { index: 1, name: 'Rear axle', y: 1.5, parts: REAR }] });

  it('puts the axle that isn’t connected on the transfer case’s free output, not behind the switched front one', () => {
    expect(plan.problems).toEqual([]);
    expect(plan.rows!.slice(1)).toEqual([['shaft', 'jbf_driveshaft_2', 'transfercase', 1]]);
    expect(plan.rewire.get(1)!.get('differential_R')).toEqual(['jbf_driveshaft_2', 1]);
  });

  it('leaves the axle already on the transfer case as it was, and the transfer case unlocked by us', () => {
    expect(plan.rewire.has(0)).toBe(false);
    expect(plan.axles.map((a) => [a.name, a.driven, a.via])).toEqual([['Front axle', true, 'transfercase_F'], ['Rear axle', true, 'a drive shaft from transfercase']]);
    expect(plan.boxDrop.size).toBe(0);
    expect(plan.boxLock.has('transfercase')).toBe(false);
  });

  it('uses the drive shaft the car’s own body carries (the Van’s), not one of ours beside it', () => {
    const body = { sys_0: { powertrain: [H, ['torsionReactor', 'torsionReactorR', 'transfercase', 1], ['shaft', 'driveshaft', 'torsionReactorR', 1]] }, sys_1: { powertrain: [H, ['shaft', 'loose', 'nothing', 1]] } } as Record<string, JbeamObject>;
    const p = planDrivetrain({ engine: ENGINE, gearbox: BOX, body, axles: [{ index: 0, name: 'Front axle', y: -1.5, parts: FRONT }, { index: 1, name: 'Rear axle', y: 1.5, parts: REAR }] });
    expect(p.rows).toBeNull();
    expect(p.rewire.size).toBe(0);
    expect(p.axles.map((a) => [a.driven, a.via])).toEqual([[true, 'transfercase_F'], [true, 'driveshaft']]);
    expect(p.path.map((s) => s.label).join()).not.toContain('loose');
  });

  it('reads an input one of the set’s components names, and keeps the retarder on the output shaft (the Percheron’s)', () => {
    const box = { box: { components: { retarderInput: 'splitter' }, powertrain: [H, ['manualGearbox', 'gearbox', 'clutch', 1], ['shaft', 'splitter', 'gearbox', 1], ['differential', 'transOutput', '$=$components.retarderInput', 1], ['hydrodynamicRetarder', 'retarder', 'transOutput', 2]] } } as Record<string, JbeamObject>;
    const axle = { a: { components: { differentialR2Input: 'intershaft_R' }, powertrain: [H, ['differential', 'transfercase_R', 'driveshaft_R', 1], ['shaft', 'intershaft_R', 'transfercase_R', 2], ['torsionReactor', 'reactor', '$=$components.differentialR2Input', 1]] } } as Record<string, JbeamObject>;
    const run = (body?: Record<string, JbeamObject>) => planDrivetrain({ engine: ENGINE, gearbox: box, axles: [{ index: 0, name: 'Rear axle', y: 1.5, parts: axle }], ...(body ? { body } : {}) });
    expect(run().source).toBe('transOutput');
    expect([...run().boxDrop]).toEqual([]);
    expect([...run().rewire.get(0)!]).toEqual([['transfercase_R', ['jbf_driveshaft_1', 1]]]);
    expect(run({ s: { powertrain: [H, ['shaft', 'driveshaft_R', 'transOutput', 1]] } }).rows).toBeNull();
  });

  it('keeps a pump the engine turns (the dump truck steers and tips with it), not a shaft to nowhere', () => {
    const extra = { ...BOX, pump: { powertrain: [H, ['hydraulicPump', 'HydraulicPump', 'mainEngine', 2], ['shaft', 'nowhere', 'gearbox', 3]] } } as Record<string, JbeamObject>;
    const p = planDrivetrain({ engine: ENGINE, gearbox: extra, axles: [{ index: 0, name: 'Front axle', y: -1.5, parts: FRONT }, { index: 1, name: 'Rear axle', y: 1.5, parts: REAR }] });
    expect([...p.boxDrop]).toEqual(['nowhere']);
  });
});
