import { Matrix4, type BufferGeometry } from 'three';

/**
 * Where a mesh's own origin is, and how it's turned, in the space its vertices are baked into. The
 * game turns a prop (a pulley, a needle, a steering wheel) about its mesh's origin, so the export
 * writes such a mesh back around it instead of around the car's.
 */
export function frameOf(g: BufferGeometry): Matrix4 | null {
  const m = g.userData.frame as number[] | undefined;
  return m ? new Matrix4().fromArray(m) : null;
}

/** Move a geometry, its frame with it. */
export function moveGeometry(g: BufferGeometry, m: Matrix4): void {
  g.applyMatrix4(m);
  const frame = frameOf(g);
  if (frame) setFrame(g, frame.premultiply(m));
}

export function setFrame(g: BufferGeometry, frame: Matrix4): void {
  const elements: number[] = [...frame.elements];
  g.userData = { ...(g.userData as Record<string, unknown>), frame: elements };
}
