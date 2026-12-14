import { describe, expect, it } from 'vitest';
import { isThisCar } from '@ingame/liveCar';
import { modelsIn } from '@ingame/currentCar';
import { projectStore } from '@renderer/app/stores/project';
import { useSceneStore } from '@renderer/app/stores/scene';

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
