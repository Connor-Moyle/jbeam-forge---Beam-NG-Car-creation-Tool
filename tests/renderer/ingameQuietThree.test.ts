import { describe, expect, it } from 'vitest';
import { quietThree } from '@ingame/quietThree';

describe('the game console', () => {
  it('drops three.js’s Collada loader notes and keeps everything else', () => {
    const seen: string[] = [];
    const target = { warn: (m: string) => seen.push(`W ${m}`), debug: (m: string) => seen.push(`D ${m}`), log: (m: string) => seen.push(`L ${m}`) };
    quietThree(target);
    target.warn('THREE.ColladaLoader: You are loading an asset with a Z-UP coordinate system.');
    target.debug('THREE.ColladaLoader: File version 1.4.1');
    target.warn('JBeam Forge: a real warning');
    target.log('THREE.WebGLRenderer: something else');
    expect(seen).toEqual(['W JBeam Forge: a real warning', 'L THREE.WebGLRenderer: something else']);
  });
});
