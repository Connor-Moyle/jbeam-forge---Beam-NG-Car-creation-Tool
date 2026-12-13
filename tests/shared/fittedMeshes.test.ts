import { describe, expect, it } from 'vitest';
import type { JbeamObject } from '@shared/jbeam/parse';
import { idleMeshes } from '@shared/suspension/fittedMeshes';

const body = (slotType: string, mesh: string, def?: string) => ({ slotType, flexbodies: [['mesh', '[group]:'], [mesh, ['g']]], ...(def ? { slots: [['type', 'default', 'description'], ['hub', def, 'Hubs']] } : {}) }) as unknown as JbeamObject;
const data = {
  root: 'susp',
  parts: { susp: body('susp', 'arm', 'hub5'), hub5: body('hub', 'hub_5_lug'), loose: body('odd', 'loose_mesh') },
  options: { slots: [], anchors: {}, parts: { hub4: body('hub', 'hub_4_lug'), hubX: body('hub', 'hub_race') } },
};
const sorted = (x: { hidden: Set<string>; unused: Set<string> }) => ({ hidden: [...x.hidden].sort(), unused: [...x.unused].sort() });

describe('the models of a set’s optional parts', () => {
  it('stay out of sight and out of the mod until chosen', () => {
    expect(sorted(idleMeshes(data, undefined))).toEqual({ hidden: ['hub_4_lug', 'hub_race'], unused: ['hub_4_lug', 'hub_race'] });
  });
  it('show when fitted, and go in the mod when offered', () => {
    const idle = sorted(idleMeshes(data, { hub: { default: 'hub4', offer: ['hubX'] } }));
    expect(idle.hidden).toEqual(['hub_5_lug', 'hub_race']);
    expect(idle.unused).toEqual([]);
  });
});
