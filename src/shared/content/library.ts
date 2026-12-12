import { z } from 'zod';
import type { LibraryItem, ObjectItem } from '../ipc-contract';
import { MaterialDefSchema, type MaterialDef } from '../materials/schema';
import type { ContentKind } from './manifest';

/**
 * A pack's files, read: <Category>/<Name>/material.json and <Group>/<Category>/<Name>/object.json,
 * each with its textures and mesh beside it. The desktop app reads them from its content folder, and
 * JBeam Forge in the game from settings/jbeamForge/library/<kind> in the game's user folder, where
 * the desktop app puts them (the game's interface can't reach the internet).
 */

export const JbmatSchema = z.object({ version: z.literal(1), name: z.string().min(1), category: z.string(), def: MaterialDefSchema });
export const ObjectFileSchema = z.object({ version: z.literal(1), name: z.string().min(1), category: z.string(), group: z.string(), mesh: z.string().min(1), material: MaterialDefSchema.nullable(), source: z.string().optional(), credit: z.string().optional(), gameMaterials: z.boolean().optional() });

/** Every texture path a material uses, per layer and slot (the game's own, under /vehicles/, stay). */
export function mapPaths(def: MaterialDef, fn: (path: string) => string): MaterialDef {
  return { ...def, layers: def.layers.map((l) => ({ ...l, maps: Object.fromEntries(Object.entries(l.maps).map(([slot, p]) => [slot, p.startsWith('/vehicles/') ? p : fn(p)])) })) };
}

/** Where the in-game version keeps packs, from the game's user folder. */
export const GAME_LIBRARY = 'settings/jbeamForge/library';

/** The file that makes a folder an item of its kind. */
export const ITEM_FILE: Record<ContentKind, (path: string) => boolean> = {
  textures: (p) => /(^|\/)material\.json$/i.test(p),
  meshes: (p) => /(^|\/)object\.json$/i.test(p),
  scripts: (p) => /\.jbscript$/i.test(p),
};

/** A readable id that stays unique however long the path: a slug plus a hash (FNV-1a) of the whole path. */
export function packId(prefix: string, path: string, max: number): string {
  let h = 0x811c9dc5;
  for (const c of path.toLowerCase()) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193) >>> 0;
  const slug = path.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  return `${prefix}_${slug.slice(0, max - prefix.length - 10)}_${h.toString(16).padStart(8, '0')}`;
}

const inside = (folder: string) => (p: string) => {
  const rel = p.replace(/\\/g, '/');
  if (rel.startsWith('/') || rel.split('/').includes('..') || /^[a-z]:/i.test(rel)) throw new Error(`a file outside its own folder (${p})`);
  return `${folder}/${rel}`;
};

/** `folder` is the item's own, absolute; `rel` the same from the pack's root. */
export function readPackMaterial(text: string, folder: string, rel: string): LibraryItem {
  const parsed = JbmatSchema.parse(JSON.parse(text));
  const id = packId('pack', rel, 64);
  return { id, name: parsed.name, category: parsed.category, savedAt: '', def: mapPaths({ ...parsed.def, id }, inside(folder)) };
}

export function readPackObject(text: string, folder: string, rel: string): ObjectItem {
  const o = ObjectFileSchema.parse(JSON.parse(text));
  const id = packId('obj', rel, 80);
  return { id, name: o.name, category: o.category, group: o.group, mesh: inside(folder)(o.mesh), material: o.material && mapPaths({ ...o.material, id: `${id}_mat` }, inside(folder)), credit: o.credit ?? null, gameMaterials: o.gameMaterials ?? false };
}

