import { describe, expect, it } from 'vitest';
import { withWheelExtras, type SetPlan } from '@shared/beamng/cutSets';
import { wheelPicks } from '@shared/export/configs';
import type { JbeamObject } from '@shared/jbeam/parse';
import { applyChoices } from '@shared/suspension/options';
import { idleMeshes } from '@shared/suspension/fittedMeshes';
import type { SetOptions } from '@shared/suspension/options';

const hub: JbeamObject = { slotType: 'car_hub_F', slots: [['type', 'default', 'description'], ['wheel_F_4', 'steelwheel_F', 'Wheel']] };
const cap: JbeamObject = { slotType: 'hubcap_F_13', information: { name: 'Chrome cap' }, flexbodies: [['mesh', '[group]:'], ['cap_mesh', ['wheel_FL']]] };
const plan = { kind: 'suspension', part: 'car_hub_F', meshes: ['hub_mesh'], shade: '', meshFile: 'x.dae', files: { 'jbeam.json': '', 'anchors.json': '', 'held.json': '' }, set: { parts: ['car_hub_F'] } } as SetPlan;

describe('what sits in the game’s own wheels', () => {
  const full = withWheelExtras(plan, [{ slot: 'hubcap_F_13', part: 'car_hubcap_F' }, { slot: 'x', part: 'nothing' }], (n) => (n === 'car_hubcap_F' ? cap : undefined));
  const options = JSON.parse(full.files['options.json']!) as SetOptions;

  it('brings the car’s hubcap with the axle, its model too', () => {
    expect(full.meshes).toEqual(['hub_mesh', 'cap_mesh']);
    expect(options.slots).toEqual([{ slotType: 'hubcap_F_13', title: 'Hubcaps', default: '', alternatives: [{ part: 'car_hubcap_F', title: 'Chrome cap' }] }]);
    expect(withWheelExtras(plan, [], () => undefined)).toBe(plan);
  });

  const choices = { hubcap_F_13: { default: 'car_hubcap_F', offer: [] }, tire_F_13x5: { default: 'tire_F_560_13', offer: [] }, wheel_F_4: { default: 'steelwheel_F', offer: [] } };

  it('shows it on the car, and hides it when it isn’t chosen', () => {
    const data = { parts: { car_hub_F: hub }, root: 'car_hub_F', options };
    expect(idleMeshes(data, choices).hidden.has('cap_mesh')).toBe(false);
    expect(idleMeshes(data, {}).hidden.has('cap_mesh')).toBe(true);
  });

  it('says the tyre and the hubcap in the configuration, not what the set’s own slots say', () => {
    const axle = { id: 'a', name: 'Front', y: 0, track: 1.4, steered: true, tuning: {}, ownMeshes: [], fitted: { setId: 's', sourceId: 'src', vehicle: 'Car', name: 'Hub', choices } };
    const doc = { meta: { slug: 'mine' }, axles: [axle] } as unknown as Parameters<typeof wheelPicks>[0];
    const sets = { s: { parts: { car_hub_F: hub }, root: 'car_hub_F', options } };
    expect(wheelPicks(doc, sets, { slot: 'mine_F_car_hub_F' })).toEqual({ hubcap_F_13: 'mine_F_car_hubcap_F', tire_F_13x5: 'tire_F_560_13' });
    // The axle left empty: nothing to say.
    expect(wheelPicks(doc, sets, { slot: '' })).toEqual({});
  });
});

describe('a wheel the car keeps in its own folder (the Percheron’s)', () => {
  const wheel: JbeamObject = { slotType: 'wheel_F_eu10', flexbodies: [['mesh', '[group]:'], ['alu_mesh', ['wheel_FL']]], slots: [['type', 'default', 'description'], ['truck_tire_F_11', 'truck_tire_F_385/55', 'Tyre']] };
  const tyre: JbeamObject = { slotType: 'truck_tire_F_11' };
  const truck: JbeamObject = { slotType: 'truck_hub_F', slots: [['type', 'default', 'description'], ['wheel_F_eu10', 'steelwheel_F_eu10', 'Wheel']] };
  const options: SetOptions = { slots: [], anchors: {}, parts: { alu: wheel, 'truck_tire_F_385/55': tyre } };
  const choices = { wheel_F_eu10: { default: 'alu', offer: [] } };

  it('comes with the axle, its tyre too; one of the game’s common wheels doesn’t', () => {
    const data = { parts: { truck_hub_F: truck }, anchors: {} };
    expect(Object.keys(applyChoices(data, { ...options, ownWheels: ['alu'] }, choices).parts).sort()).toEqual(['alu', 'truck_hub_F', 'truck_tire_F_385/55']);
    expect(Object.keys(applyChoices(data, options, choices).parts)).not.toContain('alu');
    expect(idleMeshes({ ...data, root: 'truck_hub_F', options: { ...options, ownWheels: ['alu'] } }, choices).hidden.has('alu_mesh')).toBe(false);
  });
});
