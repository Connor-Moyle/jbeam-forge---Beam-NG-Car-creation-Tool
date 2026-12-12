import { describe, expect, it } from 'vitest';
import type { Project } from '../../src/shared/project/schema';
import { hingeTravel } from '../../src/shared/hydros/travel';

/** A boot lid 0.8 m long, hinged across the car at its front edge, opening 80°. */
const doc = {
  parts: [{ id: 'body', parentPartId: null }, { id: 'lid', parentPartId: 'body' }, { id: 'wing', parentPartId: 'lid' }],
  nodes: [
    { id: 'foot', partId: 'body', pos: [0, 0.7, 0.4] },
    { id: 'edge', partId: 'lid', pos: [0, 0.8, 1] },
    { id: 'lidFront', partId: 'lid', pos: [0.3, 0.1, 1] },
    { id: 'wingTip', partId: 'wing', pos: [0, 0.8, 1.2] },
  ],
  hinges: [{ partId: 'lid', axis: [[-0.5, 0, 1], [0.5, 0, 1]], direction: 1, openAngle: 80 }],
} as unknown as Project;

describe('how far a ram may move what it works', () => {
  it('from shut to open, and no further either way', () => {
    const t = hingeTravel(doc, { id1: 'foot', id2: 'edge' })!;
    expect(t.inLimit).toBe(1);
    // 76° up, the edge is at (0, 0.19, 1.78).
    expect(t.outLimit).toBeCloseTo(Math.hypot(0.7 - 0.1935, 0.6 + 0.776) / Math.hypot(0.1, 0.6), 1);
  });
  it('whichever end is picked first, and from something fitted to the part', () => {
    expect(hingeTravel(doc, { id1: 'edge', id2: 'foot' })).toEqual(hingeTravel(doc, { id1: 'foot', id2: 'edge' }));
    expect(hingeTravel(doc, { id1: 'wingTip', id2: 'foot' })!.outLimit).toBeGreaterThan(1.5);
  });
  it('pulls in where opening shortens it', () => {
    const down = { ...doc, hinges: [{ ...doc.hinges[0]!, direction: -1 }] } as unknown as Project;
    const t = hingeTravel(down, { id1: 'foot', id2: 'edge' })!;
    expect(t.outLimit).toBe(1);
    expect(t.inLimit).toBeLessThan(1);
  });
  it('says nothing about a ram with no hinge between its ends', () => {
    expect(hingeTravel(doc, { id1: 'edge', id2: 'lidFront' })).toBeNull();
    expect(hingeTravel({ ...doc, hinges: [] }, { id1: 'foot', id2: 'edge' })).toBeNull();
  });
});
