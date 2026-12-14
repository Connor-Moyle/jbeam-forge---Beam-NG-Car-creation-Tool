import { describe, expect, it } from 'vitest';
import { definitionsOf, wantedMaterial } from '@shared/materials/gameDefs';

describe('materials a mod carries from the game', () => {
  const bx = { path: '/vehicles/bx/main.materials.json', text: '{"bx_main":{"class":"Material","mapTo":"bx_main","Stages":[{"baseColorMap":"/vehicles/bx/bx_main_b.color.png","normalMap":"bx_n.normal.png"},{},{}]},"bx_lights":{"mapTo":"bx_lights"},"pbr":{"class":"CubemapData"},}' };
  const skins = { path: 'vehicles/bx/skin.materials.json', text: '{"a":{"mapTo":"bx_main.skin.drag"},"b":{"mapTo":"bx_main.skin_interior.red"},"c":{"mapTo":"bx_lights.skin.drag"}}' };
  it('are those it names, with their paint designs and pictures in full', () => {
    const out = definitionsOf(['BX_main', 'missing'], [bx, skins]);
    expect(Object.keys(out)).toEqual(['bx_main', 'a', 'b']);
    expect(out.bx_main).toMatchObject({ Stages: [{ baseColorMap: '/vehicles/bx/bx_main_b.color.png', normalMap: '/vehicles/bx/bx_n.normal.png' }, {}, {}] });
  });
  it('come from the first file that has them, and not for names that only start alike', () => {
    expect(definitionsOf(['bx_main'], [bx, { path: 'vehicles/x/main.materials.json', text: '{"bx_main":{"other":1}}' }]).bx_main).not.toHaveProperty('other');
    expect(wantedMaterial('bx_main_dmg', new Set(['bx_main']))).toBe(false);
  });
});
