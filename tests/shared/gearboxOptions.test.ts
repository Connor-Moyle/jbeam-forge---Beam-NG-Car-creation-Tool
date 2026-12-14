import { describe, expect, it } from 'vitest';
import { buildJbeamFiles, gearboxTags } from '../../src/shared/export/jbeam';
import { configStats } from '../../src/shared/export/configStats';
import { resolveConfig, slotChoices } from '../../src/shared/export/configs';
import { parseJbeam, type JbeamObject } from '../../src/shared/jbeam/parse';
import { joinOtherGearbox, powertrainRows } from '../../src/shared/powertrain/drivetrain';
import { createPart } from '../../src/shared/parts/ops';
import { createEmptyProject, parseProject, serializeProject } from '../../src/shared/project/io';
import { removeSourceFromDoc } from '../../src/shared/project/removeSource';
import { emptyEdits } from '../../src/shared/project/schema';
import shipped from '../../src/shared/taxonomy/taxonomy.json';
import { TaxonomyFileSchema } from '../../src/shared/taxonomy/schema';
import { Classifier } from '../../src/shared/taxonomy/classify';

const tax = new Classifier(TaxonomyFileSchema.parse(shipped).entries);

const header = ['type', 'name', 'inputName', 'inputIndex'];
const rows = (parts: Record<string, JbeamObject>) => powertrainRows(parts).map((r) => [r.type, r.name, r.input, r.index]);

/** A manual whose driveline goes through a transfer case, and a front-drive automatic with its differential in the box. */
const manual = (): Record<string, JbeamObject> => ({
  m: {
    slotType: 'a_transmission',
    variables: [['name', 'type', 'unit', 'category', 'default'], ['$final', 'range', '', '', 4.1]],
    nodes: [['id', 'posX', 'posY', 'posZ'], ['g_tra1', 0, 0.5, 0.3], ['g_case', 0, 0.9, 0.3]],
    powertrain: [header, ['frictionClutch', 'clutch', 'mainEngine', 1], ['manualGearbox', 'gearbox', 'clutch', 1], ['differential', 'transfercase', 'gearbox', 1, { diffType: 'lsd', gearRatio: '$final' }], ['shaft', 'driveshaft', 'transfercase', 1, { friction: '$=$final*2' }]],
    gearbox: { gearRatios: [-3, 0, 3, 2, 1] },
    transfercase: { lsdPreload: 80, 'torqueReactionNodes:': ['g_case'], uiName: 'Transfer case' },
  },
});
const automatic = (): Record<string, JbeamObject> => ({
  a: {
    slotType: 'b_transaxle',
    nodes: [['id', 'posX', 'posY', 'posZ'], ['g_tra1', 0, 0.4, 0.3]],
    powertrain: [header, ['torqueConverter', 'torqueConverter', 'mainEngine', 1], ['automaticGearbox', 'gearbox', 'torqueConverter', 1], ['differential', 'differential_F', 'gearbox', 1, { diffType: 'open' }], ['shaft', 'transfercase', 'differential_F', 1]],
    gearbox: { gearRatios: [-2, 0, 2, 1] },
    transfercase: { friction: 9 },
  },
});

describe('several gearboxes on one car', () => {
  it('gives the other gearbox the fitted one’s line to the axles, worked out', () => {
    const parts = automatic();
    expect(joinOtherGearbox(manual(), parts, 'a')).toEqual(['a']);
    expect(rows(parts)).toEqual([
      ['torqueConverter', 'torqueConverter', 'mainEngine', 1],
      ['automaticGearbox', 'gearbox', 'torqueConverter', 1],
      ['differential', 'transfercase', 'gearbox', 1],
      ['shaft', 'driveshaft', 'transfercase', 1],
    ]);
    const body = parts.a!;
    // Its gears stay its own; the line's settings come along, less the points only the other gearbox has.
    expect(body.gearbox).toEqual({ gearRatios: [-2, 0, 2, 1] });
    expect(body.transfercase).toEqual({ lsdPreload: 80, uiName: 'Transfer case' });
    expect(JSON.stringify(body.powertrain)).toContain('"gearRatio":4.1');
    expect(JSON.stringify(body.powertrain)).toContain('$=4.1*2');
  });

  it('joins a gearbox whose own device goes by another name', () => {
    const parts = { a: { slotType: 'x', powertrain: [header, ['frictionClutch', 'clutchR', 'mainEngine', 1], ['sequentialGearbox', 'transaxle', 'clutchR', 1]] } } as Record<string, JbeamObject>;
    joinOtherGearbox(manual(), parts, 'a');
    expect(rows(parts).slice(2)).toEqual([['shaft', 'gearbox', 'transaxle', 1], ['differential', 'transfercase', 'gearbox', 1], ['shaft', 'driveshaft', 'transfercase', 1]]);
  });

  const car = () => {
    const doc = createEmptyProject({ name: 'Test Car', slug: 'test' }, '0.1.0', new Date('2026-01-01T00:00:00Z'));
    createPart(doc, tax, { taxonomyId: 'body', id: 'p_body' });
    for (const id of ['en', 'g1', 'g2']) doc.sources.push({ id, placement: { position: [0, 0, 0], rotation: [0, 0, 0], scale: 1 } } as never);
    const fit = (setId: string, sourceId: string) => ({ setId, name: setId, vehicle: 'Car', type: '', sourceId, tuning: {}, edits: emptyEdits() });
    doc.powertrain.engine = fit('car/e', 'en');
    doc.powertrain.gearbox = fit('car/m', 'g1');
    doc.powertrain.gearboxes = [fit('van/a', 'g2')];
    const bare = (parts: Record<string, JbeamObject>) => JSON.parse(JSON.stringify(parts).replaceAll('g_', '')) as Record<string, JbeamObject>;
    const engine = { e: { slotType: 'car_engine', slots: [['type', 'default', 'description'], ['a_transmission', 'm', 'Transmission']], powertrain: [header, ['combustionEngine', 'mainEngine', 'dummy', 0]], mainEngine: { torque: [['rpm', 'torque'], [0, 100], [6000, 200]], maxRPM: 6000, idleRPM: 800 } } } as unknown as Record<string, JbeamObject>;
    const sets = { 'car/e': { parts: engine, root: 'e', anchors: {} }, 'car/m': { parts: bare(manual()), root: 'm', anchors: {} }, 'van/a': { parts: bare(automatic()), root: 'a', anchors: {} } };
    return { doc, sets };
  };

  it('puts them all in one slot the engine points at, and a configuration picks', () => {
    const { doc, sets } = car();
    const files = buildJbeamFiles(doc, tax, { meshNames: new Map(), author: 'x', suspensions: sets });
    const part = (name: string) => (parseJbeam(files.find((f) => f.part === name)!.text).value as JbeamObject)[name] as JbeamObject;
    expect(part('test_G_m').slotType).toBe('test_gearbox');
    expect(part('test_G2_a').slotType).toBe('test_gearbox');
    expect(JSON.stringify(part('test_E_e').slots ?? part('test_E_e').slots2)).toContain('"test_gearbox"');
    // Both gearboxes' points go by the same names.
    expect(JSON.stringify(part('test_G2_a').nodes)).toContain('"g_tra1"');
    const slot = slotChoices(doc, tax, sets).find((s) => s.label === 'Gearbox')!;
    expect(slot.options.map((o) => o.name)).toEqual(['test_G_m', 'test_G2_a']);
    const cfg = { id: 'c', name: 'Auto', description: '', type: 'Factory', parts: { [slot.slotType]: 'test_G2_a' }, vars: {}, paints: [null, null, null] as [null, null, null] };
    expect(configStats(doc, tax, resolveConfig(doc, tax, null, sets), sets).transmission).toBe('3-speed Manual');
    expect(configStats(doc, tax, resolveConfig(doc, tax, cfg, sets), sets).transmission).toMatch(/Automatic/);
  });

  it('holds another of the car’s own gearboxes as it holds the fitted one, without bolts of ours', () => {
    const { doc, sets } = car();
    const own = { ...sets, 'car/a': { ...sets['van/a'], anchors: { b1: [0, 0.4, 0.1], gone: [9, 9, 9] } } } as unknown as typeof sets;
    own['car/a' as keyof typeof own].parts.a!.beams = [['id1:', 'id2:'], ['tra1', 'b1'], ['tra1', 'gone']];
    doc.nodes.push({ id: 'b1', pos: [0, 0.4, 0.1], weight: 4, partId: 'p_body', asInGame: true } as never);
    doc.powertrain.gearboxes![0]!.setId = 'car/a';
    doc.powertrain.gearbox!.home = { joints: [{ node: 'tra1', to: 'b1', options: { beamSpring: 5 } }, { node: 'case', to: 'b1' }], without: [] };
    const files = buildJbeamFiles(doc, tax, { meshNames: new Map(), author: 'x', suspensions: own });
    const body = (parseJbeam(files.find((f) => f.part === 'test_G2_a')!.text).value as JbeamObject).test_G2_a as JbeamObject;
    expect((body.beams as unknown[]).slice(1)).toEqual([['g_tra1', 'b1', { beamSpring: 5 }], ['g_tra1', 'b1']]);
    expect(body.nodes).toHaveLength(2);
    // One that moves a point of the body (a drift steering's rack) says so by the body's name for it.
    own['car/a' as keyof typeof own].parts.a!.nodes = [['id', 'posX', 'posY', 'posZ'], ['tra1', 0, 0.4, 0.3], ['b1', 0, 0.5, 0.1]];
    const again = buildJbeamFiles(doc, tax, { meshNames: new Map(), author: 'x', suspensions: own }).find((f) => f.part === 'test_G2_a')!.text;
    expect(again).toContain('["b1",');
    expect(again).not.toContain('g_b1');
  });

  it('is saved and opened again with its tags', () => {
    const { doc } = car();
    const tags = gearboxTags(doc.powertrain);
    for (const g of [doc.powertrain.gearbox!, ...doc.powertrain.gearboxes!]) g.tag = tags.get(g.sourceId)!;
    doc.sources = [];
    expect(parseProject(serializeProject(doc)).project.powertrain.gearboxes?.[0]?.tag).toBe('G2');
  });

  it('keeps the slot and names it had with a single gearbox, and promotes the next when one goes', () => {
    const { doc, sets } = car();
    removeSourceFromDoc(doc, 'g1');
    expect(doc.powertrain.gearbox?.setId).toBe('van/a');
    expect(doc.powertrain.gearboxes).toEqual([]);
    const files = buildJbeamFiles(doc, tax, { meshNames: new Map(), author: 'x', suspensions: sets });
    expect(files.find((f) => f.part === 'test_G_a')!.text).toContain('test_G_b_transaxle');
  });
});
