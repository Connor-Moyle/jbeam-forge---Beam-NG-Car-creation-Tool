import { describe, expect, it } from 'vitest';
import { nodesBlockingHinges, nodesTouchingOtherParts, pointTriangleDistance, restOfTrim } from '../../src/shared/export/contact';

describe('nodes that start against another part', () => {
  it('measures a point’s distance to a triangle', () => {
    expect(pointTriangleDistance([0.2, 0.2, 0.5], [0, 0, 0], [1, 0, 0], [0, 1, 0])).toBeCloseTo(0.5);
    expect(pointTriangleDistance([2, 0, 0], [0, 0, 0], [1, 0, 0], [0, 1, 0])).toBeCloseTo(1);
  });

  it('finds a grille node tucked against the bumper, not one clear of it or on the bumper itself', () => {
    const nodes = [
      { id: 'bp1', partId: 'bumper', pos: [0, 0, 0] as const },
      { id: 'bp2', partId: 'bumper', pos: [1, 0, 0] as const },
      { id: 'bp3', partId: 'bumper', pos: [0, 0, 1] as const },
      { id: 'gr1', partId: 'grille', pos: [0.3, 0.01, 0.3] as const },
      { id: 'gr2', partId: 'grille', pos: [0.3, 0.2, 0.3] as const },
    ];
    const tris = [{ ids: ['bp1', 'bp2', 'bp3'] as [string, string, string], partId: 'bumper' }];
    expect([...nodesTouchingOtherParts(nodes, tris)]).toEqual(['gr1']);
  });
});

describe('parts made to close against the body', () => {
  it('keep their contact: a door shuts on the jamb, and the jamb stays solid for it', () => {
    const nodes = [
      { id: 'b1', partId: 'body', pos: [0, 0, 0] as const },
      { id: 'b2', partId: 'body', pos: [1, 0, 0] as const },
      { id: 'b3', partId: 'body', pos: [0, 0, 1] as const },
      { id: 'd1', partId: 'door', pos: [0.3, 0.01, 0.3] as const },
      { id: 'd2', partId: 'door', pos: [0.6, 0.01, 0.3] as const },
      { id: 'd3', partId: 'door', pos: [0.3, 0.01, 0.6] as const },
    ];
    const tris = [
      { ids: ['b1', 'b2', 'b3'] as [string, string, string], partId: 'body' },
      { ids: ['d1', 'd2', 'd3'] as [string, string, string], partId: 'door' },
    ];
    expect(nodesTouchingOtherParts(nodes, tris).size).toBeGreaterThan(0);
    expect([...nodesTouchingOtherParts(nodes, tris, undefined, new Set(['door']))]).toEqual([]);
  });
});

describe('what stands in the way of a hinged part', () => {
  // A door sitting 1 cm inside a body panel that covers its opening, hinged at its front edge.
  const door = [
    { id: 'd1', partId: 'door', pos: [0.79, -0.9, 0.3] as const },
    { id: 'd2', partId: 'door', pos: [0.79, 0.3, 0.3] as const },
    { id: 'd3', partId: 'door', pos: [0.79, 0.3, 0.8] as const },
  ];
  const body = [
    { id: 'b1', partId: 'body', pos: [0.8, -1, 0] as const },
    { id: 'b2', partId: 'body', pos: [0.8, 1, 0] as const },
    { id: 'b3', partId: 'body', pos: [0.8, 0.4, 1.6] as const },
    // One the door's own skin would have to pass, and one well clear.
    { id: 'out', partId: 'body', pos: [0.95, 0.1, 0.4] as const },
    { id: 'clear', partId: 'body', pos: [0, 0, 0.4] as const },
  ];
  const tris = [
    { ids: ['d1', 'd2', 'd3'] as const, partId: 'door' },
    { ids: ['b1', 'b2', 'b3'] as const, partId: 'body' },
  ];
  const hinge = { axis: [[0.79, -0.95, 0.3], [0.79, -0.95, 0.8]] as const, openAngle: 70, direction: -1 as const, moving: new Set(['door']) };

  it('finds the door’s nodes inside the panel and the body’s nodes in its path, and no others', () => {
    const found = nodesBlockingHinges(door, tris, [hinge]);
    expect([...found]).toEqual([]); // nothing but the door itself: nothing to pass
    const all = nodesBlockingHinges([...door, ...body], tris, [hinge]);
    expect(all.has('d2') && all.has('d3')).toBe(true);
    expect(all.has('out')).toBe(true);
    expect(all.has('clear')).toBe(false);
  });

  it('finds a node the door only brushes past (a sill 1 cm under its edge), not one 10 cm below', () => {
    const sill = [
      { id: 'skirt', partId: 'skirt', pos: [0.8, -0.1, 0.29] as const },
      { id: 'low', partId: 'skirt', pos: [0.8, -0.1, 0.2] as const },
    ];
    const found = nodesBlockingHinges([...door, ...sill], tris, [hinge]);
    expect(found.has('skirt')).toBe(true);
    expect(found.has('low')).toBe(false);
  });

  it('swinging the other way, into the car, meets nothing here', () => {
    const inwards = nodesBlockingHinges([...door, ...body], tris, [{ ...hinge, direction: 1 }]);
    expect(inwards.has('out')).toBe(false);
  });
});

describe('trim that runs along a door', () => {
  const part = (id: string, n: number) => Array.from({ length: n }, (_, i) => ({ id: `${id}${i}`, partId: id }));
  const nodes = [...part('skirt', 8), ...part('bumper', 8), ...part('door', 2)];
  it('goes altogether: the nodes left over would hook the door as it slams', () => {
    expect([...restOfTrim(nodes, new Set(['skirt0', 'skirt1', 'door0']), new Set(['door']))]).toEqual(['skirt2', 'skirt3', 'skirt4', 'skirt5', 'skirt6', 'skirt7']);
  });
  it('but not a part nowhere near it, nor the door itself', () => {
    expect(restOfTrim(nodes, new Set(['door0']), new Set(['door'])).size).toBe(0);
  });
});
