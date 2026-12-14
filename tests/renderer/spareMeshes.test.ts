import { describe, expect, it } from 'vitest';
import { spareMeshes } from '../../src/ingame/ownSets';
import type { JbeamObject } from '../../src/shared/jbeam/parse';

describe('meshes a car shows or not by what else is fitted (the 200BX’s battery)', () => {
  const radiator = {
    flexbodies: [
      ['mesh', '[group]:', 'nonFlexMaterials'],
      ['support', ['rad']],
      ['crap', ['body', 'shock'], [], { disable: '$= $components.relocateBattery == true' }],
      ['crap_custom', ['body', 'shock'], [], { disable: '$= $components.relocateBattery ~= true', deformGroup: 'batt' }],
    ],
  } as unknown as JbeamObject;
  const car = () => ({
    main: 'car',
    tree: [{ part: 'radsupport' }, { part: 'engine' }],
    flexbodies: [{ mesh: 'support', part: 'radsupport', nodes: ['r1'] }, { mesh: 'crap', part: 'radsupport', nodes: ['b1', 's1'], more: { breakGroup: 'x' } }],
  }) as unknown as Parameters<typeof spareMeshes>[0];

  it('brings the one not showing, where its stand-in hangs, each with its rule', () => {
    const c = car();
    expect(spareMeshes(c, () => true, (p) => (p === 'radsupport' ? radiator : undefined))).toEqual(['crap_custom']);
    expect(c.flexbodies.slice(1)).toEqual([
      { mesh: 'crap', part: 'radsupport', nodes: ['b1', 's1'], more: { breakGroup: 'x', disable: '$= $components.relocateBattery == true' } },
      { mesh: 'crap_custom', part: 'radsupport', nodes: ['b1', 's1'], more: { deformGroup: 'batt', disable: '$= $components.relocateBattery ~= true' } },
    ]);
  });

  it('leaves the sets’ own alone: they come with their rules', () => {
    const c = car();
    expect(spareMeshes(c, (p) => p !== 'radsupport', (p) => (p === 'radsupport' ? radiator : undefined))).toEqual([]);
    expect(c.flexbodies).toHaveLength(2);
  });
});
