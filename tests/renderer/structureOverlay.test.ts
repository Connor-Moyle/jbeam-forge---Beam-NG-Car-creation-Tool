import { describe, expect, it } from 'vitest';
import { aeroTriangles, structureData } from '../../src/renderer/panels/viewport/structureOverlay';

const nodes = [
  { id: 'a', partId: 'p', pos: [0, 0, 1] as [number, number, number] },
  { id: 'b', partId: 'p', pos: [1, 0, 1] as [number, number, number] },
  { id: 'c', partId: 'p', pos: [0, 1, 1] as [number, number, number] },
];

describe('3D view structure', () => {
  it('draws a hydraulic ram as a line between its two nodes', () => {
    const doc = { nodes, beams: [{ id1: 'a', id2: 'b', partId: 'p', kind: 'edge' as const }], parts: [], hydros: [{ id1: 'a', id2: 'c', partId: 'p' }] } as unknown as Parameters<typeof structureData>[0];
    const d = structureData(doc, () => undefined);
    expect(d.beamPositions.length).toBe(12); // the beam and the ram
    expect(Array.from(d.beamPositions.slice(6))).toEqual([0, 0, 1, 0, 1, 1]);
    // Focus on another part: neither is drawn.
    expect(structureData(doc, () => undefined, new Set(['other'])).beamPositions.length).toBe(0);
  });

  it('stars a coupler, joins it to what it holds, and stars a tow ball for another vehicle', () => {
    const at = (id: string, x: number, options?: object) => ({ id, pos: [x, 0, 0], weight: 1, partId: 'p', options });
    const doc = { nodes: [at('grab', 0, { couplerTag: 'lock' }), at('held', 1, { tag: 'lock' }), at('ball', 2, { tag: 'tow' })], beams: [], parts: [] } as unknown as Parameters<typeof structureData>[0];
    // Three lines a star, two stars, one line between.
    expect(structureData(doc, () => undefined).beamPositions.length / 6).toBe(7);
    expect(structureData(doc, () => undefined, new Set(['other'])).beamPositions.length).toBe(0);
  });

  it('the aero view colours a part’s triangles that catch air, and none of a part without aero', () => {
    const doc = { nodes, tris: [{ ids: ['a', 'b', 'c'], partId: 'p' }] } as unknown as Parameters<typeof aeroTriangles>[0];
    const on = aeroTriangles(doc, () => ({ lift: 70, drag: 44 }));
    expect(on.positions.length).toBe(9);
    expect(on.colors.length).toBe(9);
    expect(aeroTriangles(doc, () => null).positions.length).toBe(0);
  });
});
