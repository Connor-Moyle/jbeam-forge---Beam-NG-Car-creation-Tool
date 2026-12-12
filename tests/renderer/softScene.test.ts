import { describe, expect, it } from 'vitest';
import { BoxGeometry, SphereGeometry } from 'three';
import { coarseSoup, dragInView, drawPainted, frameBox, lensOf, nudgeAxes, paint, pickBeam, pickMesh, pickNode, project, projectAll, rayOf, soupFrom, soupOf, type SoftCamera } from '@renderer/panels/viewport/softScene';

const camera: SoftCamera = { target: [0, 0, 0], yaw: 0, pitch: 0, distance: 10, fov: 45 };

describe('the 3D view without WebGL', () => {
  it('sees the car the right way round', () => {
    const front = lensOf(camera, 800, 600);
    expect(project(front, [0, 0, 0])?.slice(0, 2)).toEqual([400, 300]);
    expect(project(front, [0, 0, 1])![1]).toBeLessThan(300); // up is up
    expect(project(front, [1, 0, 0])![0]).toBeGreaterThan(400); // facing the nose, the car's left is on the right
    expect(project(front, [0, -1, 0])![2]).toBeCloseTo(9); // and the nose is nearer
    const left = lensOf({ ...camera, yaw: 90 }, 800, 600);
    expect(project(left, [0, -1, 0])![0]).toBeLessThan(400); // from its left side, the nose points left
    expect(project(front, [0, -11, 0])).toBeNull(); // behind the camera
    const all = projectAll(left, new Float32Array([0, -1, 0, 11, 0, 0]));
    expect([...all].slice(0, 2)).toEqual(project(left, [0, -1, 0])!.slice(0, 2).map((v) => Math.fround(v)));
    expect(all[5]).toBe(0);
  });

  it('turns a canvas point into the ray that lands back on it, and a drag into the same distance', () => {
    const l = lensOf({ target: [1, 2, 0.5], yaw: 33, pitch: 21, distance: 6, fov: 60 }, 900, 500);
    const d = rayOf(l, 137, 402);
    const p = project(l, [l.eye[0] + d[0] * 4, l.eye[1] + d[1] * 4, l.eye[2] + d[2] * 4])!;
    expect(p[0]).toBeCloseTo(137, 3);
    expect(p[1]).toBeCloseTo(402, 3);
    const at = project(l, [1, 2, 0.5])!;
    const by = dragInView(l, 50, -30, at[2]);
    const then = project(l, [1 + by[0], 2 + by[1], 0.5 + by[2]])!;
    expect(then[0] - at[0]).toBeCloseTo(50, 3);
    expect(then[1] - at[1]).toBeCloseTo(-30, 3);
  });

  it('nudges along the car’s axes as the screen shows them', () => {
    expect(nudgeAxes(lensOf({ ...camera, yaw: 80 }, 8, 6))).toEqual({ right: [0, 1, 0], up: [0, 0, 1] });
    const top = nudgeAxes(lensOf({ ...camera, yaw: 180, pitch: 89 }, 8, 6));
    expect(top).toEqual({ right: [-1, 0, 0], up: [0, -1, 0] });
  });

  it('frames a box whole, from any side and in a narrow panel', () => {
    for (const [yaw, pitch, w, h] of [[0, 0, 800, 600], [35, 20, 300, 900], [180, 89.5, 900, 200]] as const) {
      const c = frameBox({ ...camera, yaw, pitch }, [-1, -2, 0], [1, 2, 1.5], w / h);
      const l = lensOf(c, w, h);
      for (const x of [-1, 1]) for (const y of [-2, 2]) for (const z of [0, 1.5]) {
        const p = project(l, [x, y, z])!;
        expect(p[0]).toBeGreaterThan(-w * 0.1);
        expect(p[0]).toBeLessThan(w * 1.1);
        expect(p[1]).toBeGreaterThan(-h * 0.1);
        expect(p[1]).toBeLessThan(h * 1.1);
      }
    }
    expect(frameBox(camera, [Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity], 1)).toBe(camera);
  });

  it('keeps each triangle’s material, and leaves out slivers and broken points', () => {
    const box = soupOf(new BoxGeometry(1, 1, 1));
    expect(box.count).toBe(12);
    expect(new Set(box.slots).size).toBe(6);
    expect(box.min).toEqual([-0.5, -0.5, -0.5]);
    const s = soupFrom([0, 0, 0, 1, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0, 0, NaN, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0], null);
    expect(s.count).toBe(1);
    expect(soupFrom([], null).count).toBe(0);
  });

  it('draws furthest first and picks what is in front', () => {
    const near = soupOf(new BoxGeometry(1, 0.1, 1).translate(0, -2, 0));
    const far = soupOf(new BoxGeometry(1, 0.1, 1).translate(0, 2, 0));
    const l = lensOf(camera, 800, 600);
    const items = [{ key: 'near', soup: near, colors: [[1, 0, 0, 1]] as const }, { key: 'far', soup: far, colors: [[0, 0, 1, 1]] as const }];
    const p = paint(items, l, 800, 600);
    const blue = (t: number) => p.fills[p.fill[t]!]!.style.startsWith('rgb(0,0');
    expect(blue(p.order[0]!)).toBe(true);
    expect(blue(p.order[p.count - 1]!)).toBe(false);
    expect(pickMesh(items, l.eye, rayOf(l, 400, 300))).toMatchObject({ key: 'near', normal: [0, -1, 0] });
    expect(pickMesh(items, l.eye, rayOf(l, 5, 5))).toBeNull();
  });

  it('can stop part way and carry on', () => {
    const calls: string[] = [];
    const ctx = new Proxy({}, { get: (_t, k) => () => calls.push(String(k)), set: () => true }) as unknown as CanvasRenderingContext2D;
    const p = paint([{ key: 'a', soup: soupOf(new SphereGeometry(1, 32, 24)), colors: [[1, 1, 1, 1]] }], lensOf(camera, 400, 400), 400, 400);
    const at = drawPainted(ctx, p, 0, () => true);
    expect(at).toBe(128);
    expect(drawPainted(ctx, p, at)).toBe(p.count);
    expect(calls.filter((c) => c === 'fill')).toHaveLength(p.count);
  });

  it('draws a much lighter copy while moving, in the same place', () => {
    const full = soupOf(new SphereGeometry(1, 64, 48));
    const light = coarseSoup(full);
    expect(light.count).toBeLessThan(full.count * 0.3);
    expect(light.count).toBeGreaterThan(40);
    for (let k = 0; k < 3; k++) {
      expect(light.min[k]).toBeGreaterThan(-1.05);
      expect(light.max[k]).toBeGreaterThan(0.8);
    }
    const small = soupOf(new BoxGeometry(1, 1, 1));
    expect(coarseSoup(small)).toBe(small);
  });

  it('picks nodes and beams near the pointer only', () => {
    const l = lensOf(camera, 800, 600);
    const nodes = [{ id: 'back', pos: [0, 3, 0] as const }, { id: 'front', pos: [0, -3, 0] as const }, { id: 'side', pos: [2, 0, 0] as const }];
    expect(pickNode(nodes, l, 402, 301)).toBe('front');
    expect(pickNode(nodes, l, 700, 100)).toBeNull();
    const beam = { a: [-2, 0, 1] as const, b: [2, 0, 1] as const };
    const y = project(l, [0, 0, 1])![1];
    expect(pickBeam([beam], l, 400, y + 2)).toBe(beam);
    expect(pickBeam([beam], l, 400, y + 40)).toBeNull();
  });
});
