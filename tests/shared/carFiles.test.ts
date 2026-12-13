import { describe, expect, it } from 'vitest';
import { looseJsonProblem, withCarFiles } from '@shared/export/carFiles';
import { triggerNodes } from '@shared/export/jbeam';
import { CarFileSchema, type Project } from '@shared/project/schema';

describe('a car’s own files in the mod', () => {
  it('go in beside the scripts’, both sets of actions and keys in one file', () => {
    const out = withCarFiles(
      [{ path: 'vehicles/a/input_actions.json', text: '{"mine":{"order":1},"both":{"order":2}}' }, { path: 'vehicles/a/inputmaps/keyboard.json', text: '{"bindings":[{"control":"k"}]}' }],
      [{ path: 'input_actions.json', text: '{"theirs":{"order":3},"both":{"order":9}}' }, { path: 'inputmaps/keyboard.json', text: '{"bindings":[{"control":"j"}]}' }, { path: 'lua/controller/bus.lua', text: 'return {}' }],
      'vehicles/a',
    );
    expect(out.map((f) => f.path)).toEqual(['vehicles/a/input_actions.json', 'vehicles/a/inputmaps/keyboard.json', 'vehicles/a/lua/controller/bus.lua']);
    expect(JSON.parse(out[0]!.text!)).toEqual({ theirs: { order: 3 }, both: { order: 2 }, mine: { order: 1 } });
    expect(JSON.parse(out[1]!.text!)).toEqual({ bindings: [{ control: 'k' }, { control: 'j' }] });
    expect(out[2]!.text).toBe('return {}');
  });

  it('stay in the car’s folder', () => {
    const ok = (path: string) => CarFileSchema.safeParse({ path, text: '' }).success;
    expect(['lua/customInputs.lua', 'lua/controller/bus.lua', 'input_actions.json', 'inputmaps/keyboard_upfits.json', 'citybus_default.interaction.json', 'schoolbus/md_series_schoolbus_default.interaction.json'].every(ok)).toBe(true);
    expect(['lua/../../x.lua', '../input_actions.json', 'main.materials.json', '/lua/a.lua', 'lua/a.exe', '../x.interaction.json', '/x.interaction.json'].some(ok)).toBe(false);
    expect(looseJsonProblem('// c\n{}')).not.toBeNull();
    expect(looseJsonProblem('{ // c\n "a": 1, }')).toBeNull();
  });
});

describe('what a click-point sits on', () => {
  const part = (id: string, parentPartId: string | null) => ({ id, parentPartId, variantOf: null });
  const doc = (nodes: [string, string][]) => ({ parts: [part('body', null), part('door', 'body'), part('card', 'door'), part('visor', 'body')], nodes: nodes.map(([id, partId]) => ({ id, partId, pos: [0, 0, 0] })) }) as unknown as Pick<Project, 'parts' | 'nodes'>;
  const ids = (d: Pick<Project, 'parts' | 'nodes'>, p: string) => triggerNodes(d, p).map((n) => n.id);

  it('its own part when that has the nodes, else what moves with it, else what it’s on', () => {
    const d = doc([['b1', 'body'], ['b2', 'body'], ['b3', 'body'], ['d1', 'door'], ['c1', 'card'], ['c2', 'card']]);
    expect(ids(d, 'body')).toEqual(['b1', 'b2', 'b3']);
    expect(ids(d, 'door')).toEqual(['d1', 'c1', 'c2']);
    expect(ids(d, 'visor')).toEqual(['b1', 'b2', 'b3']);
  });
});
