import { describe, expect, it } from 'vitest';
import { wearsGameMaterials } from '../../src/renderer/import/importFlow';

describe('a model in the game’s own materials, read again from a saved project', () => {
  const m = (sourceId: string, gameMaterial: string | null) => ({ origin: { sourceId, name: 'x' }, gameMaterial }) as never;
  it('misses no textures; one with a material of its own may', () => {
    expect(wearsGameMaterials({ materials: [m('a', 'disc_brake'), m('b', null)] }, 'a')).toBe(true);
    expect(wearsGameMaterials({ materials: [m('a', 'disc_brake'), m('a', null)] }, 'a')).toBe(false);
    expect(wearsGameMaterials({ materials: [] }, 'a')).toBe(false);
  });
});
