import { describe, expect, it } from 'vitest';
import { isThisCar } from '@ingame/liveCar';
import { type projectStore } from '@renderer/app/stores/project';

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
