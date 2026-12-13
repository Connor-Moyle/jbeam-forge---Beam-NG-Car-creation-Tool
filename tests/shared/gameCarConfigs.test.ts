import { describe, expect, it } from 'vitest';
import { carOfMeshes, leftOff, mainPart, partsOfConfig, readPc } from '@shared/gameCars/configs';
import type { JbeamObject } from '@shared/jbeam/parse';

const part = (slotType: string, mesh: string | null, ...slots: [string, string][]) =>
  ({ slotType, ...(mesh ? { flexbodies: [['mesh', '[group]:'], [mesh, ['g']]] } : {}), slots: [['type', 'default', 'description'], ...slots.map(([t, d]) => [t, d, t])] }) as unknown as JbeamObject;
const own = new Map<string, JbeamObject>([
  ['car', part('main', null, ['body', 'coupe'])],
  ['coupe', part('body', 'coupe_shell', ['bumper', 'bumper_std'], ['wing', ''])],
  ['hatch', part('body', 'hatch_shell', ['bumper', 'bumper_std'], ['wing', ''])],
  ['bumper_std', part('bumper', 'bumper_std')],
  ['bumper_gt', part('bumper', 'bumper_gt')],
  ['wing_gt', part('wing', 'wing_gt')],
]);
const names = (pc: string) => {
  const { main, picks } = readPc(pc);
  return partsOfConfig(mainPart(own, main)!, picks, (n) => own.get(n)).map((p) => p.part);
};

describe('the parts a game configuration puts on the car', () => {
  it('are its picks, and the defaults where it says nothing', () => {
    expect(names('{"parts":{}}')).toEqual(['car', 'coupe', 'bumper_std']);
    expect(names('{"format":2,"mainPartName":"car","parts":{"body":"hatch","bumper":"bumper_gt","wing":"wing_gt"}}')).toEqual(['car', 'hatch', 'bumper_gt', 'wing_gt']);
  });
  it('can be picked by place, left empty, or listed the old way', () => {
    expect(names('{"parts":{"/body/bumper/":"bumper_gt"}}')).toEqual(['car', 'coupe', 'bumper_gt']);
    expect(names('{"parts":{"bumper":""}}')).toEqual(['car', 'coupe']);
    expect(names('{"body":"hatch",}')).toEqual(['car', 'hatch', 'bumper_std']);
  });
  it('fall back to the default for one that isn’t there any more', () => {
    expect(names('{"parts":{"bumper":"bumper_gone"}}')).toEqual(['car', 'coupe', 'bumper_std']);
  });
});

describe('the meshes it leaves off', () => {
  it('are the car’s own that none of those parts use, never the user’s', () => {
    const known = [...own.values()].flatMap((b) => ((b.flexbodies as string[][] | undefined)?.slice(1) ?? []).map((r) => r[0]!));
    const parts = partsOfConfig('car', new Map([['body', 'hatch']]), (n) => own.get(n));
    const meshes = ['coupe_shell', 'hatch_shell', 'bumper_std.001', 'bumper_gt', 'my_spoiler'].map((name) => ({ key: `s:${name}`, name }));
    expect(leftOff({ parts, known }, meshes)).toEqual(['s:coupe_shell', 's:bumper_gt']);
  });
  it('tells which car a model is', () => {
    const cars = [{ model: 'a', known: new Set(['hood', 'door']) }, { model: 'b', known: new Set(['hood']) }];
    expect(carOfMeshes(['Hood', 'door', 'x'], cars)).toBe('a');
    expect(carOfMeshes(['q', 'w', 'e', 'r', 't', 'hood'], cars)).toBeNull();
  });
});
