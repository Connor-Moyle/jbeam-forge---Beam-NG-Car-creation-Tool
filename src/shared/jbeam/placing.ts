import { isJbeamObject, type JbeamValue } from './parse';

/**
 * Where a flexbody's row puts its mesh: "pos", "rot" (degrees) and "scale". The game turns about
 * the mesh's own Y, then X, then Z ("euler order is +Z +X +Y intrinsic" in its meshs.lua), in the
 * car's space: shared meshes (hubs, licence plates, wings) are made at the middle of the car and
 * put in place by their rows.
 */

export interface Placing {
  pos?: V3;
  rot?: V3;
  scale?: V3;
}
type V3 = readonly [number, number, number];
/** Three rows of three. */
type M3 = readonly [V3, V3, V3];

export function turnOf(rot: V3 = [0, 0, 0], scale: V3 = [1, 1, 1]): M3 {
  const [x, y, z] = rot.map((d) => (d * Math.PI) / 180) as [number, number, number];
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)];
  const r: M3 = [
    [cz * cy - sz * sx * sy, -sz * cx, cz * sy + sz * sx * cy],
    [sz * cy + cz * sx * sy, cz * cx, sz * sy - cz * sx * cy],
    [-cx * sy, sx, cx * cy],
  ];
  return r.map((row) => [row[0] * scale[0], row[1] * scale[1], row[2] * scale[2]] as V3) as unknown as M3;
}

/** As a COLLADA matrix: row by row, positions in the last column. */
export function placingMatrix(at: Placing): number[] {
  const m = turnOf(at.rot, at.scale);
  const p = at.pos ?? [0, 0, 0];
  return [...m[0], p[0], ...m[1], p[1], ...m[2], p[2], 0, 0, 0, 1];
}

const three = (v: JbeamValue | undefined, or: number): V3 | null => {
  if (v === undefined) return [or, or, or];
  if (!isJbeamObject(v)) return null;
  const out = (['x', 'y', 'z'] as const).map((k) => (v[k] === undefined ? or : v[k]));
  return out.every((n) => typeof n === 'number' && Number.isFinite(n)) ? (out as unknown as V3) : null;
};

/**
 * A set's mesh goes into a mod where the set was moved to, and its row then turns it about the middle
 * of the car: what "pos" has to gain for the mesh to end up moved by `offset` and nothing else.
 * Null when there's nothing to make up for, or when the row turns it by a formula.
 */
export function turnedOffset(row: { rot?: JbeamValue; scale?: JbeamValue }, offset: V3): V3 | null {
  const [rot, scale] = [three(row.rot, 0), three(row.scale, 1)];
  if (!rot || !scale) return null;
  const m = turnOf(rot, scale);
  const gain = m.map((r, i) => offset[i]! - (r[0] * offset[0] + r[1] * offset[1] + r[2] * offset[2])) as unknown as V3;
  return gain.some((g) => Math.abs(g) > 1e-6) ? gain : null;
}
