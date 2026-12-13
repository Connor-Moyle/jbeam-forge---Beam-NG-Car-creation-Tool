import type { JbeamValue } from '../jbeam/parse';
import { isTable, rowsOf, tableOf, textOf } from './sections';

/** A mesh's name in the model it came from: its key without the source, the piece of a split and the importer's "(2)". */
export const nameInModel = (key: string): string => key.slice(key.indexOf(':') + 1).replace(/\/.*$/, '').replace(/ \(\d+\)$/, '').replace(/\.\d{3}$/, '');

/** Lights the game makes itself: no mesh to find. */
const LIGHTS = /^(SPOTLIGHT|POINTLIGHT)$/;

/** Meshes a system's props move (they're no flexbodies then). */
export function movedMeshes(props: JbeamValue | undefined): string[] {
  return rowsOf(props).rows.flatMap((r) => (typeof r.values.mesh === 'string' && !LIGHTS.test(r.values.mesh) ? [r.values.mesh] : []));
}

/** A table that names meshes, by their names in the mod; rows on meshes the mod hasn't are left out ("Mesh not found"). */
export function withExportedMeshes(section: JbeamValue, exported: (mesh: string) => string | undefined): JbeamValue | null {
  if (!isTable(section)) return section;
  const { header, rows } = rowsOf(section);
  if (!header.includes('mesh')) return section;
  const kept = rows.flatMap((r) => {
    const mesh = textOf(r.values.mesh);
    const name = LIGHTS.test(mesh) ? mesh : exported(mesh);
    return name ? [{ ...r, values: { ...r.values, mesh: name } }] : [];
  });
  return kept.length ? tableOf(header, kept) : null;
}
