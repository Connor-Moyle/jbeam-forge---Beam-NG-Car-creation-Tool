import { describe, expect, it } from 'vitest';
import { fades, isThisCar } from '@ingame/liveCar';
import { modelsIn } from '@ingame/currentCar';
import { projectStore } from '@renderer/app/stores/project';
import { useSceneStore } from '@renderer/app/stores/scene';
import { startOptionSync } from '@renderer/powertrain/commands';
import { createEmptyProject } from '@shared/project/io';
import { emptyEdits } from '@shared/project/schema';

describe('is the car in the game the one being worked on', () => {
  type Doc = ReturnType<typeof projectStore.getState>['doc'];
  const doc = (slug: string) => ({ meta: { slug } }) as unknown as Doc;
  it('is the exported one, or the one it was opened from', () => {
    expect(isThisCar('van_edit', doc('van_edit'))).toBe(true);
    expect(isThisCar('van', doc('van_edit'))).toBe(true);
    expect(isThisCar('covet', doc('van_edit'))).toBe(false);
    expect(isThisCar(null, doc('van_edit'))).toBe(false);
    expect(isThisCar('van', null)).toBe(false);
  });
});

describe('the models of a car about to be put in the game', () => {
  it('are waited for while they are being read, and not for ever', async () => {
    type State = ReturnType<typeof useSceneStore.getState>['sources'];
    projectStore.setState({ doc: { sources: [{ id: 'a' }, { id: 'b' }] } as never });
    useSceneStore.setState({ sources: { a: { status: 'ready' }, b: { status: 'loading' } } as unknown as State });
    expect(await modelsIn(150)).toBe(false);
    setTimeout(() => useSceneStore.setState({ sources: { a: { status: 'ready' }, b: { status: 'missing' } } as unknown as State }), 120);
    expect(await modelsIn(2000)).toBe(true);
    projectStore.setState({ doc: null });
  });
});

describe('several engines in one place, in the game’s picture', () => {
  it('shows the fitted one by the names it has on the car, and hides the others', () => {
    const doc = createEmptyProject({ name: 'Bx edit', slug: 'bx_edit' }, '0.1.0', new Date('2026-01-01T00:00:00Z'));
    const fit = (sourceId: string) => ({ setId: `bx/${sourceId}`, name: sourceId, vehicle: 'BX', type: '', sourceId, tuning: {}, edits: emptyEdits() });
    doc.powertrain.engine = fit('small');
    doc.powertrain.alternates = [fit('large')];
    doc.assignments = { 'small:bx_block': 'p', 'large:bx_block': 'q', 'large:bx_header': 'q' };
    const meshes = (id: string, ...names: string[]) => ({ sourceId: id, status: 'ready', meshes: names.map((name) => ({ key: `${id}:${name}`, name, sourceId: id })) });
    projectStore.setState({ doc });
    useSceneStore.setState({ hidden: {}, focus: { partId: null, parts: [], meshKeys: ['small:bx_block'] }, sources: { small: meshes('small', 'bx_block'), large: meshes('large', 'bx_block', 'bx_header') } as never });
    startOptionSync();
    const { hidden } = useSceneStore.getState();
    expect([hidden['small:bx_block'], hidden['large:bx_block'], hidden['large:bx_header']].map(Boolean)).toEqual([false, true, true]);
    const look = fades();
    expect(look.show).toEqual(['bx_block', 'bx_edit_bx_block']);
    // The other engine's block has the same name in its file: the fitted one's isn't hidden with it.
    expect(look.hide).not.toContain('bx_block');
    expect(look.hide).toContain('bx_edit_bx_block_2');
    expect(look.hide).toContain('bx_header');
    projectStore.setState({ doc: null });
  });
});
