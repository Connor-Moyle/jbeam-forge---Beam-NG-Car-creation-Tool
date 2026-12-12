import { describe, expect, it } from 'vitest';
import { powerStopsAt } from '../../src/shared/export/installCheck';
import type { JbeamObject } from '../../src/shared/jbeam/parse';
import { powertrainChain } from '../../src/shared/powertrain/chain';
import { applyAlternate, applyDrivetrainToAxle, planAlternate, planDrivetrain, powertrainRows, type DriveAxle, type DrivetrainPlan } from '../../src/shared/powertrain/drivetrain';
import { definedNodes, transplantSuspension } from '../../src/shared/suspension/transplant';

/** Suspensions offered beside the fitted one (a configuration's long-travel axles). */

const H = ['type', 'name', 'inputName', 'inputIndex'];
type Parts = Record<string, JbeamObject>;
const ENGINE: Parts = { eng: { powertrain: [H, ['combustionEngine', 'mainEngine', 'dummy', 0]] } };
const BOX: Parts = { box: { powertrain: [H, ['manualGearbox', 'gearbox', 'mainEngine', 1], ['shaft', 'transfercase', 'gearbox', 1]] } };
/** The ETK rear: its own driveshaft from the transfer case. */
const etk = (): Parts => ({
  susp: { powertrain: [H, ['shaft', 'wheelaxleRL', 'differential_R', 1, { connectedWheel: 'RL' }], ['shaft', 'wheelaxleRR', 'differential_R', 2, { connectedWheel: 'RR' }]] },
  diff: { powertrain: [H, ['shaft', 'driveshaft', 'transfercase', 1], ['differential', 'differential_R', 'driveshaft', 1, { gearRatio: 3.2 }]] },
});
/** The desert truck's: a differential waiting for the truck's own driveshaft. */
const truck = (): Parts => ({
  t: { powertrain: [H, ['shaft', 'axleRL', 'differential_R', 1, { connectedWheel: 'RL' }], ['shaft', 'axleRR', 'differential_R', 2, { connectedWheel: 'RR' }]] },
  tdiff: { powertrain: [H, ['differential', 'differential_R', 'driveshaft', 1, { gearRatio: 4.5 }]] },
});
const truckFront = (): Parts => ({ f: { powertrain: [H, ['differential', 'differential_F', 'driveshaft_F', 1], ['shaft', 'axleFL', 'differential_F', 1, { connectedWheel: 'FL' }], ['shaft', 'axleFR', 'differential_F', 2, { connectedWheel: 'FR' }]] } });
/** Wheel shafts only, no differential. */
const bare = (): Parts => ({ b: { pressureWheels: [['name', 'hubGroup'], ['RL', 'h'], ['RR', 'h']], powertrain: [H, ['shaft', 'axleRL', 'differential_X', 1, { connectedWheel: 'RL' }], ['shaft', 'axleRR', 'differential_X', 2, { connectedWheel: 'RR' }]] } });

const axles = (front: Parts, rear: Parts): DriveAxle[] => [{ index: 0, name: 'Front axle', y: -1.4, parts: front }, { index: 1, name: 'Rear axle', y: 1.3, parts: rear }];
const reached = (plan: DrivetrainPlan, ...sets: Parts[]) => powertrainChain([...Object.values(ENGINE), ...Object.values(BOX), ...(plan.rows ? [{ powertrain: plan.rows } as JbeamObject] : []), ...sets.flatMap((s) => Object.values(s))]).wheels.sort();

describe('another suspension for an axle', () => {
  it('takes its power where the fitted one does, not from a shaft only its own car had', () => {
    const [fitted, other] = [etk(), truck()];
    const plan = planDrivetrain({ engine: ENGINE, gearbox: BOX, axles: axles({ f: {} }, fitted) });
    expect(reached(plan, other)).toEqual([]);
    expect(applyAlternate(other, 't', planAlternate(plan, 1, fitted, other))).toEqual(['tdiff']);
    expect(reached(plan, other)).toEqual(['RL', 'RR']);
    expect(powertrainRows({ d: other.tdiff! })[0]).toMatchObject({ input: 'transfercase', index: 1, options: { gearRatio: 4.5 } });
  });

  it('the same when the fitted one is fed by a shaft we added', () => {
    const [fitted, other] = [truck(), truck()];
    const plan = planDrivetrain({ engine: ENGINE, gearbox: BOX, axles: axles({ f: {} }, fitted) });
    applyAlternate(other, 't', planAlternate(plan, 1, fitted, other));
    applyDrivetrainToAxle(fitted, plan, 1);
    expect(reached(plan, fitted)).toEqual(['RL', 'RR']);
    expect(reached(plan, other)).toEqual(['RL', 'RR']);
  });

  it('on an axle that isn’t driven it rolls freely', () => {
    const other = truckFront();
    const plan = planDrivetrain({ engine: ENGINE, gearbox: BOX, axles: axles({ f: {} }, etk()) });
    applyAlternate(other, 'f', planAlternate(plan, 0, { f: {} }, other));
    expect(powertrainRows(other)).toEqual([]);
    expect(reached(plan, etk(), other)).toEqual(['RL', 'RR']);
  });

  it('with no differential of its own it gets one, with the fitted one’s ratio', () => {
    const [fitted, other] = [etk(), bare()];
    const plan = planDrivetrain({ engine: ENGINE, gearbox: BOX, axles: axles({ f: {} }, fitted) });
    applyAlternate(other, 'b', planAlternate(plan, 1, fitted, other));
    expect(reached(plan, other)).toEqual(['RL', 'RR']);
    expect(powertrainRows(other).find((r) => r.type === 'differential')).toMatchObject({ name: 'differential_X', input: 'transfercase', options: { gearRatio: 3.2 } });
  });

  it('where a differential was added for the axle, its own gives way to that one', () => {
    const [fitted, other] = [bare(), truck()];
    const plan = planDrivetrain({ engine: ENGINE, gearbox: BOX, axles: axles({ f: {} }, fitted) });
    expect(plan.axles[1]!.given).toBe(true);
    applyAlternate(other, 't', planAlternate(plan, 1, fitted, other));
    expect(powertrainRows(other).some((r) => r.type === 'differential')).toBe(false);
    expect(reached(plan, other)).toEqual(['RL', 'RR']);
  });

  it('the export’s check names where the power stops, configuration by configuration', () => {
    const main: JbeamObject = { slots2: [['name', 'allowTypes', 'denyTypes', 'default', 'description'], ['m_E', ['m_E'], [], 'm_eng', ''], ['m_R', ['m_R'], [], 'm_good', '']] };
    const wheel = (input: string): JbeamObject => ({ powertrain: [H, ['shaft', 'ax', input, 1, { connectedWheel: 'RL' }]] });
    const files = Object.entries({ m: main, m_eng: ENGINE.eng!, m_good: wheel('mainEngine'), m_bad: wheel('driveshaft') }).map(([part, body]) => ({ part, text: JSON.stringify({ [part]: body }) }));
    expect(powerStopsAt(files, 'm', {}, 'm_')).toBeNull();
    expect(powerStopsAt(files, 'm', { m_R: 'm_bad' }, 'm_')).toBe('mainEngine');
  });
});

describe('a long-travel coilover’s top on another track', () => {
  const parts: Parts = {
    s: {
      slotType: 's',
      nodes: [['id', 'posX', 'posY', 'posZ'], { nodeWeight: 4 }, ['cb1l', 0.8, -1.4, 1.15], ['cb2l', 0.68, -1.4, 1.15], ['x', 0.2, -1.4, 0.4]],
      beams: [['id1:', 'id2:'], ['top', 'cb1l'], ['top', 'cb2l'], ['x', 'other']],
      rails: { body: { 'links:': ['cb1l', 'cb2l'] } },
      slidenodes: [['id:', 'railName', 'attached', 'fixToRail'], ['top', 'body', true, true]],
    },
  };
  const at = (d: number) => {
    const t = transplantSuspension({ parts, root: 's', anchors: { top: [0.74, -1.4, 1.15], other: [0.3, -1.4, 0.5] }, offset: [0, 0.1, 0], partPrefix: 'm_', nodePrefix: 'f_', target: [['a', 0.1, 0.9], ['b', 0.4, 1.3], ['c', -0.3, 1], ['d', 0.2, 0.2]].map(([id, x, z], i) => ({ id: id as string, pos: [x as number, -1 - i * 0.2, z as number] as [number, number, number] })), meshNames: {}, tuning: {}, ...(d ? { track: { half: 0.9, d, centre: 0 } } : {}) });
    return definedNodes(t.parts.m_s!);
  };

  it('moves with the rail it slides on, so it starts between the rail’s ends', () => {
    expect(at(0).get('f_top')![0]).toBeCloseTo(0.74);
    for (const d of [0.17, -0.12]) {
      const nodes = at(d);
      const [top, out, inner] = ['f_top', 'f_cb1l', 'f_cb2l'].map((n) => nodes.get(n)!);
      expect(out![0]).toBeCloseTo(0.8 + d);
      expect(top![0]).toBeCloseTo((out![0] + inner![0]) / 2);
      // A frame point nothing slides on stays with the frame.
      expect(nodes.get('f_other')![0]).toBeCloseTo(0.3);
    }
  });
});
