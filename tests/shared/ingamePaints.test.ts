import { describe, expect, it } from 'vitest';
import { paintsFromGame } from '@shared/ingame/paints';
import { infoPaints } from '@shared/paints/paints';

describe('a car from the game keeps its colours', () => {
  const green = { baseColor: [0.2, 0.5, 0.4, 1.2], metallic: 0.5, roughness: 0.07, clearcoat: 0, clearcoatRoughness: 0 };
  const black = { baseColor: [0, 0, 0, 1], metallic: 0, roughness: 0.5, clearcoat: 1, clearcoatRoughness: 0 };
  it('names the paints it wears, and adds one it has only now', () => {
    const own = { ...black, baseColor: [0.9, 0.1, 0.1, 1] };
    const paints = paintsFromGame({ 'Opal Green': green, Black: black }, [{ ...green, roughness: 0.0700000002 }, black, own]);
    expect(paints.list.map((p) => p.name)).toEqual(['Black', 'Opal Green', 'As opened 3']);
    const info = infoPaints({ paints });
    expect([info.defaultPaintName1, info.defaultPaintName2, info.defaultPaintName3]).toEqual(['Opal Green', 'Black', 'As opened 3']);
    expect((info.paints as Record<string, unknown>)['Opal Green']).toEqual(green);
  });
  it('is fine with a car that has none', () => expect(paintsFromGame({}, [])).toEqual({ list: [], defaults: [null, null, null] }));
});
