import { isJbeamObject, parseJbeam, type JbeamValue } from '../jbeam/parse';

/**
 * The game loads the materials in a car's own folder and in vehicles/common, and no others. A mod
 * that uses another car's (its own original's, a borrowed engine's) carries their definitions; the
 * pictures stay the game's.
 */

/** The name a mesh uses a material by: its `mapTo`, else its key. */
export const materialName = (key: string, body: { mapTo?: JbeamValue }): string => (typeof body.mapTo === 'string' && body.mapTo.trim() ? body.mapTo.trim() : key);

/**
 * Whether a material is one of these, or a paint design of one: the game finds a design by name
 * ("bx_main" in the "drag" design is "bx_main.skin.drag"), so nothing in the car names it.
 */
export function wantedMaterial(name: string, wanted: ReadonlySet<string>): boolean {
  const n = name.toLowerCase();
  if (wanted.has(n)) return true;
  const design = n.search(/\.skin(_\w+)?\./);
  return design > 0 && wanted.has(n.slice(0, design));
}

/** A picture named without its folder is beside the file naming it: said in full, it's found from another folder too. */
function inFull(v: JbeamValue, folder: string): JbeamValue {
  if (typeof v === 'string') return /^[^/\\@]+\.(dds|png|jpe?g|hdr)$/i.test(v) ? `${folder}/${v}` : v;
  if (Array.isArray(v)) return v.map((x) => inFull(x, folder));
  return isJbeamObject(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, inFull(x, folder)])) : v;
}

/** Every material a materials file defines, with its pictures' paths in full. `path` is the file's, in the game. */
export function materialDefs(path: string, text: string): { key: string; name: string; body: JbeamValue }[] {
  const { value } = parseJbeam(text);
  if (!isJbeamObject(value)) return [];
  const folder = `/${path.replace(/^\/+/, '').replace(/\/[^/]*$/, '')}`;
  return Object.entries(value).flatMap(([key, body]) =>
    isJbeamObject(body) && (body.class === undefined || body.class === 'Material') ? [{ key, name: materialName(key, body), body: inFull(body, folder) }] : [],
  );
}

/** The definitions of these materials, from the files given (the first that has one wins). */
export function definitionsOf(names: readonly string[], files: readonly { path: string; text: string }[]): Record<string, unknown> {
  const wanted = new Set(names.map((n) => n.toLowerCase()));
  const out: Record<string, unknown> = {};
  const had = new Set<string>();
  for (const f of files)
    for (const d of materialDefs(f.path, f.text)) {
      if (had.has(d.name.toLowerCase()) || !wantedMaterial(d.name, wanted)) continue;
      had.add(d.name.toLowerCase());
      out[d.key] = d.body;
    }
  return out;
}
