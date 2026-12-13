import type { JbeamObject } from '../jbeam/parse';
import { slotRows, type SetChoices } from '../suspension/options';

/**
 * Which of a driven car's parts are its suspensions, engine and gearbox, from the game's own
 * list of what sits in every slot.
 */

/** One filled (or empty) slot of the car: the part in it ('' when empty) and the part it belongs to. */
export interface GameSlot {
  slot: string;
  part: string;
  parent: string;
  /** Every slot from the car's main part down to this one: "/covet_suspension_F/covet_hub_F/". */
  path: string;
}

export type GearKind = 'suspension' | 'engine' | 'gearbox';

export interface GearRoot {
  kind: GearKind;
  part: string;
  path: string;
}

/** The outermost part of each kind (a solid axle inside a suspension belongs to that suspension); one engine, one gearbox. */
export function gearRoots(tree: readonly GameSlot[], kindOf: (part: string) => GearKind | null): GearRoot[] {
  const roots: GearRoot[] = [];
  for (const row of [...tree].sort((a, b) => a.path.length - b.path.length)) {
    const kind = row.part ? kindOf(row.part) : null;
    if (!kind) continue;
    if (roots.some((r) => r.kind === kind && (kind !== 'suspension' || row.path.startsWith(r.path) || r.part === row.part))) continue;
    roots.push({ kind, part: row.part, path: row.path });
  }
  return roots;
}

/** The slots below a part where this car has something other than the game's default, as the choices a fitted set keeps. */
export function drivenChoices(tree: readonly GameSlot[], root: GearRoot, find: (part: string) => JbeamObject | undefined, roots: readonly GearRoot[] = [], /** Parts the set brings without being asked. */ brings: (part: string) => boolean = () => true): SetChoices {
  // A gearbox hangs on its engine's slot, but it is a set of its own: chosen here too, the engine brought a second one.
  const apart = roots.filter((r) => r.path !== root.path && r.path.startsWith(root.path));
  const out: SetChoices = {};
  for (const row of tree) {
    if (row.path === root.path || !row.path.startsWith(root.path) || apart.some((r) => row.path.startsWith(r.path))) continue;
    const declared = slotRows(find(row.parent) ?? {}).find((r) => r.key === row.slot);
    // The usual part is a choice too where the set leaves it out (a truck's mud flaps, in a slot of its rear axle).
    if (!declared || (declared.def === row.part && (!row.part || brings(row.part)))) continue;
    if (row.part && !find(row.part)) continue;
    out[row.slot] = { default: row.part, offer: [] };
  }
  return out;
}

/** Every part the gear brings: its own structure and meshes stay out of the copy, the sets have them. */
export function gearParts(tree: readonly GameSlot[], roots: readonly GearRoot[]): Set<string> {
  const under = (row: GameSlot) => roots.some((r) => row.path.startsWith(r.path));
  const elsewhere = new Set(tree.filter((r) => r.part && !under(r)).map((r) => r.part));
  return new Set(tree.filter((r) => r.part && under(r) && !elsewhere.has(r.part)).map((r) => r.part));
}
