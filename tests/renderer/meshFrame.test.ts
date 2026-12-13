import { describe, expect, it } from 'vitest';
import { BoxGeometry, Euler, Group, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Vector3 } from 'three';
import { bakeMeshes, toBeamng } from '@renderer/import/normalize';
import { applyPlacement } from '@renderer/import/placement';
import { writeDae } from '@renderer/export/dae';
import { ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader.js';

/** What the game has for a needle: a node of its own, turned and off the car's origin. */
describe('a mesh the game turns about its own origin', () => {
  it('is written with the node it had, moved with the car', () => {
    const node = new Matrix4().compose(new Vector3(0.3, -0.8, 0.9), new Quaternion().setFromEuler(new Euler(1.2, 0.3, -0.4)), new Vector3(1, 1, 1));
    const needle = new Mesh(new BoxGeometry(0.1, 0.01, 0.02), new MeshBasicMaterial());
    needle.name = 'needle';
    needle.applyMatrix4(node);
    const root = new Group().add(needle);
    const [mesh] = toBeamng(bakeMeshes(root), 'src', { scale: 1, upAxis: '+y', forwardAxis: '-z' } as never);
    const frame = new Matrix4().fromArray(mesh!.geometry.userData.frame as number[]);
    const before = new Vector3().setFromMatrixPosition(frame);
    applyPlacement([mesh!], { position: [0, 0, 0], rotation: [0, 0, 0], scale: 1 } as never, { position: [1, 2, 3], rotation: [0, 0, 0], scale: 1 } as never);
    const moved = mesh!.geometry.userData.frame as number[];
    expect(new Vector3().setFromMatrixPosition(new Matrix4().fromArray(moved)).distanceTo(before.add(new Vector3(1, 2, 3)))).toBeLessThan(1e-6);

    const xml = writeDae([{ name: 'needle', geometry: mesh!.geometry, materials: ['m'], flipV: false, frame: moved }], []);
    const back = new ColladaLoader().parse(xml, '')!.scene;
    const out = back.getObjectByName('needle') as Mesh;
    const read = (out.geometry ?? (out.children[0] as Mesh).geometry).getAttribute('position');
    // In its own space the box is the box it was…
    const size = Math.max(...Array.from({ length: read.count }, (_, i) => Math.abs(read.getX(i))));
    expect(size).toBeCloseTo(0.05, 4);
    // …and its node puts it where it's baked.
    const matrix = /<node id="needle"[^>]*><matrix[^>]*>([^<]*)</.exec(xml)![1]!.split(' ').map(Number);
    expect(matrix[3]).toBeCloseTo(moved[12]!, 5);
    expect(matrix[11]).toBeCloseTo(moved[14]!, 5);
  });
});
