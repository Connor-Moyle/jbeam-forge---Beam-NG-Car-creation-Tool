import { describe, expect, it } from 'vitest';
import { buildJbeamFiles } from '../../src/shared/export/jbeam';
import { parseJbeam, type JbeamObject } from '../../src/shared/jbeam/parse';
import { createPart } from '../../src/shared/parts/ops';
import { createEmptyProject } from '../../src/shared/project/io';
import { refLean } from '../../src/shared/proxy/derive';
import { Classifier } from '../../src/shared/taxonomy/classify';
import { TaxonomyFileSchema } from '../../src/shared/taxonomy/schema';
import shipped from '../../src/shared/taxonomy/taxonomy.json';

const tax = new Classifier(TaxonomyFileSchema.parse(shipped).entries);

describe('where the game takes a car’s axes from', () => {
  it('keeps the game car’s own points though its corners are another part’s', () => {
    const doc = createEmptyProject({ name: 'Test Car', slug: 'test' }, '0.1.0', new Date('2026-01-01T00:00:00Z'));
    createPart(doc, tax, { taxonomyId: 'body', id: 'p_body' });
    createPart(doc, tax, { taxonomyId: 'hood', id: 'p_hood', parentPartId: 'p_body' });
    const node = (id: string, pos: [number, number, number], partId = 'p_body') => doc.nodes.push({ id, pos, weight: 4, partId, asInGame: true });
    node('f2r', [-0.25, -0.1, 0.21]);
    node('f3r', [-0.25, 0.48, 0.21]);
    node('f2l', [0.25, -0.1, 0.21]);
    node('f7r', [-0.25, -0.1, 0.46], 'p_hood');
    node('roof', [0, 0.27, 1.29]);
    node('far', [0.71, -0.1, 0.21]);
    node('f15ll', [0.6, -1.9, 0.3], 'p_hood');
    node('f15rr', [-0.6, -1.9, 0.3], 'p_hood');
    doc.proxy.refNodes = { ref: 'f2r', back: 'f3r', left: 'f2l', up: 'f7r', leftCorner: 'f15ll', rightCorner: 'f15rr' };
    const body = buildJbeamFiles(doc, tax, { meshNames: new Map(), author: 'x' }).find((f) => f.part === 'test_body')!;
    const part = (parseJbeam(body.text).value as JbeamObject).test_body as JbeamObject;
    expect((part.refNodes as unknown[])[1]).toEqual(['f2r', 'f3r', 'f2l', 'f7r', 'f15ll', 'f15rr']);
  });

  it('counts an up point that is not above as leaning', () => {
    const rows = [['a', 0, 0, 0], ['b', 0, 1, 0], ['l', 1, 0, 0], ['u', 0, 0, 1], ['roof', 0.25, 0.37, 1.08]].map(([id, x, y, z]) => ({ id, pos: [x, y, z], weight: 1, partId: 'p' })) as never;
    expect(refLean({ ref: 'a', back: 'b', left: 'l', up: 'u' }, rows)).toBe(0);
    expect(refLean({ ref: 'a', back: 'b', left: 'l', up: 'roof' }, rows)).toBeGreaterThan(20);
  });
});
