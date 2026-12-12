import { Matrix4, Mesh, type BufferGeometry, type Object3D } from 'three';
import { drawPainted, frameBox, lensOf, paint, soupOf, type SoftItem } from '@renderer/panels/viewport/softScene';
import { lookOf } from '@renderer/panels/viewport/softView';

/** Thumbnails drawn on a plain canvas, where there is no WebGL (inside the game). */
let webgl: boolean | null = null;
export function hasWebGL(): boolean {
  if (webgl === null) {
    const gl = document.createElement('canvas').getContext('webgl2');
    webgl = !!gl;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
  return webgl;
}

/** Loader space (Y up) to the soft view's (Z up). */
const UP = new Matrix4().set(1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1);

/** An object from three quarters, filling a square picture (PNG data URL); null with nothing to draw. */
export function softThumbnail(root: Object3D, size: number): string | null {
  root.updateMatrixWorld(true);
  const items: SoftItem[] = [];
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const g = (o.geometry as BufferGeometry).clone().applyMatrix4(new Matrix4().multiplyMatrices(UP, o.matrixWorld));
    const soup = soupOf(g);
    g.dispose();
    if (!soup.count) return;
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i]!, soup.min[i]!);
      max[i] = Math.max(max[i]!, soup.max[i]!);
    }
    items.push({ key: String(items.length), soup, colors: (Array.isArray(o.material) ? o.material : [o.material]).map(lookOf) });
  });
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx || !items.length) return null;
  const lens = lensOf(frameBox({ target: [0, 0, 0], yaw: 40, pitch: 22, distance: 3, fov: 35 }, min, max, 1), size, size);
  drawPainted(ctx, paint(items, lens, size, size));
  return c.toDataURL('image/png');
}
