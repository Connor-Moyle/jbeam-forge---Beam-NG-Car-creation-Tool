import { projectStore } from '@renderer/app/stores/project';
import { addFromTemplate } from '@renderer/scripts/commands';
import { outputName } from '@shared/lua/templates';
import { HYDRO_DEFAULTS, type Hydro } from '@shared/hydros/schema';
import { hingeTravel } from '@shared/hydros/travel';

/**
 * Hydraulic rams (Moving parts → Hydraulics): a ram between two nodes picked in edit mode, its
 * settings, and keys to drive it (the "Hydraulic ram on keys" script, made and wired in one step).
 */

const newId = () => `hydro_${crypto.randomUUID().slice(0, 8)}`;

/** A ram between the two picked nodes; null with the reason it can't be made. */
export function addHydro(nodeIds: readonly string[]): { id: string } | { error: string } {
  const doc = projectStore.getState().doc;
  if (!doc) return { error: 'Open a mod first.' };
  if (nodeIds.length !== 2) return { error: 'Pick the two nodes the ram joins (edit mode, Tab): one on each part it moves between.' };
  const [a, b] = nodeIds.map((id) => doc.nodes.find((n) => n.id === id));
  if (!a || !b) return { error: 'Those nodes are no longer there: pick them again.' };
  if (Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2]) < 0.05) return { error: 'The two nodes are less than 5 cm apart: a ram needs some length to move.' };
  const id = newId();
  const n = (doc.hydros ?? []).length + 1;
  const hydro: Hydro = { id, partId: a.partId, label: `Ram ${n}`, id1: a.id, id2: b.id, input: 'steering_input', ...HYDRO_DEFAULTS, ...hingeTravel(doc, { id1: a.id, id2: b.id }) };
  projectStore.getState().execute({ label: 'Add hydraulic ram', apply: (d) => void (d.hydros = [...(d.hydros ?? []), hydro]) });
  return { id };
}

export function updateHydro(id: string, patch: Partial<Omit<Hydro, 'id'>>, label = 'Change hydraulic ram'): void {
  projectStore.getState().execute({
    label,
    coalesce: `hydro:${id}:${Object.keys(patch).join(',')}`,
    apply: (d) => {
      const h = d.hydros?.find((x) => x.id === id);
      if (h) Object.assign(h, patch);
    },
  });
}

export function removeHydro(id: string): void {
  projectStore.getState().execute({ label: 'Remove hydraulic ram', apply: (d) => void (d.hydros = (d.hydros ?? []).filter((x) => x.id !== id)) });
}

/** Drive the ram with keys: a "Hydraulic ram on keys" script, and the ram set to follow it. */
export function keysForHydro(id: string): string | null {
  const scriptId = addFromTemplate('hydraulic_keys');
  const script = projectStore.getState().doc?.scripts?.find((s) => s.id === scriptId);
  if (!script) return null;
  updateHydro(id, { input: outputName(script.name, '') }, 'Drive the ram with keys');
  return script.id;
}
