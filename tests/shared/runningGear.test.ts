import { describe, expect, it } from 'vitest';
import { drivenChoices, gearParts, gearRoots, type GameSlot, type GearKind } from '../../src/shared/ingame/runningGear';
import type { JbeamObject } from '../../src/shared/jbeam/parse';

/** The driven car's own suspension, engine and gearbox, found in the game's list of what is in every slot. */

const row = (path: string, part: string, parent: string): GameSlot => ({ slot: path.split('/').at(-2)!, part, parent, path });
const tree = [
  row('/door/', 'door', 'body'),
  row('/susp_F/', 'susp_F', 'body'),
  row('/susp_F/spring/', 'spring_sport', 'susp_F'),
  row('/susp_F/bar/', '', 'susp_F'),
  row('/susp_F/hub/', 'hub', 'susp_F'),
  row('/susp_F/axle/', 'axle', 'susp_F'),
  row('/engine/', 'engine', 'body'),
  row('/engine/box/', 'box_5', 'engine'),
  row('/engine/box/diff/', 'diff_lsd', 'box_5'),
  row('/engine/intake/', 'turbo', 'engine'),
  row('/radiator/', 'radiator', 'body'),
];
const slots = (...rows: [string, string][]): JbeamObject => ({ slots: [['type', 'default', 'description'], ...rows.map(([t, d]) => [t, d, t])] });
const bodies: Record<string, JbeamObject> = {
  susp_F: slots(['spring', 'spring'], ['bar', 'bar'], ['hub', 'hub'], ['axle', 'axle']),
  engine: slots(['box', 'box_4'], ['intake', 'intake']),
  box_5: slots(['diff', 'diff']),
  spring_sport: {}, hub: {}, axle: {}, turbo: {}, diff_lsd: {},
};
const kinds: Record<string, GearKind> = { susp_F: 'suspension', axle: 'suspension', engine: 'engine', box_5: 'gearbox' };
const roots = gearRoots(tree, (p) => kinds[p] ?? null);
const find = (p: string) => bodies[p];

describe('the running gear of the car being driven', () => {
  it('is the outermost part of each kind: an axle inside a suspension is part of it', () => {
    expect(roots.map((r) => r.part).sort()).toEqual(['box_5', 'engine', 'susp_F']);
  });

  it('keeps what this car has in each slot, an emptied one too, and says nothing of the defaults', () => {
    const r = roots.find((x) => x.part === 'susp_F')!;
    expect(drivenChoices(tree, r, find, roots)).toEqual({ spring: { default: 'spring_sport', offer: [] }, bar: { default: '', offer: [] } });
  });

  it('leaves the gearbox to its own set', () => {
    expect(drivenChoices(tree, roots.find((x) => x.part === 'engine')!, find, roots)).toEqual({ intake: { default: 'turbo', offer: [] } });
    expect(drivenChoices(tree, roots.find((x) => x.part === 'box_5')!, find, roots)).toEqual({ diff: { default: 'diff_lsd', offer: [] } });
  });

  it('takes every part of it out of the plain structure, and nothing else', () => {
    expect([...gearParts(tree, roots)].sort()).toEqual(['axle', 'box_5', 'diff_lsd', 'engine', 'hub', 'spring_sport', 'susp_F', 'turbo']);
  });
});
