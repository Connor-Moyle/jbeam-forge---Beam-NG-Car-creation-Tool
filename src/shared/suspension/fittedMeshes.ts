import { flexMeshes, propMeshes } from '../beamng/cutSets';
import type { JbeamObject } from '../jbeam/parse';
import { applyChoices, isGameWheelPart, slotRows, type SetChoices, type SetOptions } from './options';

/**
 * A set's file has the models of its optional parts too (the four-lug hubs, the race coilovers).
 * Which of them aren't on the car with these choices, and which aren't even offered in the game's
 * parts menu, so needn't be in the mod.
 */
export function idleMeshes(data: { parts: Record<string, JbeamObject>; root: string; options?: SetOptions | undefined }, choices: SetChoices | undefined): { hidden: Set<string>; unused: Set<string> } {
  const meshes = (bodies: Iterable<JbeamObject>) => new Set([...bodies].flatMap((b) => [...flexMeshes(b), ...propMeshes(b)]));
  const reached = (parts: Record<string, JbeamObject>) => {
    const seen = new Set<string>();
    const queue = [data.root];
    for (let name = queue.pop(); name !== undefined; name = queue.pop()) {
      const body = parts[name];
      if (!body || seen.has(name)) continue;
      seen.add(name);
      for (const r of slotRows(body)) if (r.def) queue.push(r.def);
    }
    return seen;
  };
  const picked = applyChoices({ parts: data.parts, anchors: {} }, data.options, choices).parts;
  const stock = reached(data.parts);
  const on = reached(picked);
  // In a slot of the game's own wheel (a hubcap), which no part of the set declares.
  const declared = new Set([...Object.entries(data.parts), ...Object.entries(data.options?.parts ?? {})].filter(([n, b]) => !isGameWheelPart(b, n, data.options?.ownWheels)).flatMap(([, b]) => slotRows(b).map((r) => r.key)));
  for (const [slot, c] of Object.entries(choices ?? {})) if (!declared.has(slot) && c.default) on.add(c.default);
  // A part no slot default leads to is in the set for another reason: it stays as it was.
  const shown = meshes(Object.entries(picked).flatMap(([n, b]) => (on.has(n) || (data.parts[n] && !stock.has(n)) ? [b] : [])));
  const offered = meshes(Object.values(picked));
  const all = [...meshes(Object.values(data.parts)), ...meshes(Object.values(data.options?.parts ?? {}))];
  return { hidden: new Set(all.filter((m) => !shown.has(m))), unused: new Set(all.filter((m) => !offered.has(m))) };
}
