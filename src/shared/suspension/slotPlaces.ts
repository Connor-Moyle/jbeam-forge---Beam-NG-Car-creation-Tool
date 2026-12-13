import { isJbeamObject, type JbeamObject, type JbeamValue } from '../jbeam/parse';
import { slotTypesOf } from '../jbeam/slots';
import { componentValues, coordinate, shiftOffset, variableDefaults, type V3 } from './transplant';

/**
 * Where slots put what is in them. A slot row's "nodeOffset" (x by the side of the car each point is
 * on) and "nodeMove" (x as it is) move the points, meshes and lights of the part in it, and of the
 * parts in that part's slots: the game hands a slot's settings down the tree, where a slot that says
 * its own replaces the one above ("nodeOffset" the nodeOffset, "nodeMove" the nodeMove). The trucks
 * are put together that way: one rear axle, moved back with the length of the frame.
 */

/** Set by the in-game app on a set's first part: what the slots above it on its own car do to it, in numbers. */
export const PLACED = 'slotPlace';

const KEY = /^node(Offset|Move|Rotate)\d{0,2}$/;
/** The settings in force, worked out: "nodeOffset" → { x, y, z }. */
export type Place = Readonly<Record<string, Readonly<Record<string, number>>>>;

/** A row's placing settings put over those handed down: text in place of one ("nodeOffset": "") ends it. */
export function handedDown(above: Place, row: JbeamObject, num: (v: JbeamValue | undefined) => number): Place {
  const said = Object.entries(row).filter(([k]) => KEY.test(k));
  if (!said.length) return above;
  const out: Record<string, Readonly<Record<string, number>>> = { ...above };
  for (const [k, v] of said) {
    if (isJbeamObject(v)) out[k] = Object.fromEntries(Object.entries(v).map(([axis, n]) => [axis, num(n)]));
    else delete out[k];
  }
  return out;
}

/** How far that moves a point on this side of the car (-1, 0, 1); null when it turns it as well. */
export function placeShift(place: Place, side: number): V3 | null {
  const d: V3 = [0, 0, 0];
  for (const [k, v] of Object.entries(place)) {
    if (k.startsWith('nodeRotate')) {
      if (v.x || v.y || v.z) return null;
      continue;
    }
    d[0] += (v.x ?? 0) * (k.startsWith('nodeOffset') ? side : 1);
    d[1] += v.y ?? 0;
    d[2] += v.z ?? 0;
  }
  return d;
}

const without = (o: JbeamObject): JbeamObject => Object.fromEntries(Object.entries(o).filter(([k]) => !KEY.test(k)));
const tables = ['slots', 'slots2'] as const;

interface Row {
  table: (typeof tables)[number];
  index: number;
  options: JbeamObject;
  def: string;
  accepts: string[];
}

function rowsOf(part: JbeamObject): Row[] {
  return tables.flatMap((table) => {
    const t = part[table];
    if (!Array.isArray(t) || !Array.isArray(t[0])) return [];
    const h = t[0].map(String);
    const at = (row: JbeamValue[], name: string) => (h.includes(name) ? row[h.indexOf(name)] : undefined);
    return t.flatMap((row, index): Row[] => {
      if (!index || !Array.isArray(row)) return [];
      const last = row[row.length - 1];
      const allow = at(row, 'allowTypes');
      const types = [...(Array.isArray(allow) ? allow : [allow]), at(row, 'type')].filter((x): x is string => typeof x === 'string');
      const def = at(row, 'default');
      return [{ table, index, options: isJbeamObject(last) ? last : {}, def: typeof def === 'string' ? def : '', accepts: types }];
    });
  });
}

/** A part's points, meshes, lights and cameras moved to where the slot it's in puts them. */
export function movedPart(part: JbeamObject, place: Place, num: (v: JbeamValue | undefined) => number): JbeamObject {
  const table = (section: 'nodes' | 'flexbodies' | 'props' | 'camerasInternal', move: (row: JbeamValue[], place: Place, header: string[]) => JbeamValue[]) => {
    const t = part[section];
    if (!Array.isArray(t) || !Array.isArray(t[0])) return {};
    const header = t[0].map(String);
    let now = place;
    return {
      [section]: t.flatMap((row, i): JbeamValue[] => {
        if (!i) return [row];
        // A setting in the part itself counts from there on ("nodeOffset": "" for what the slot shouldn't move).
        if (isJbeamObject(row)) {
          now = handedDown(now, row, num);
          const rest = without(row);
          return Object.keys(rest).length || !Object.keys(row).length ? [rest] : [];
        }
        if (!Array.isArray(row)) return [row];
        const last = row[row.length - 1];
        const own = row.length > header.length && isJbeamObject(last) && Object.keys(last).some((k) => KEY.test(k)) ? last : null;
        return [move(own ? [...row.slice(0, -1), without(own)] : row, own ? handedDown(now, own, num) : now, header)];
      }),
    };
  };
  const by = (at: JbeamObject, p: Place): JbeamObject => {
    const d = placeShift(p, Math.sign(num(at.x)));
    return d ? { ...at, ...Object.fromEntries((['x', 'y', 'z'] as const).map((k, j) => [k, shiftOffset(at[k] ?? 0, d[j]!)])) } : at;
  };
  const columns = (names: readonly string[]) => (row: JbeamValue[], p: Place, header: string[]) => {
    const cols = names.map((c) => header.indexOf(c));
    if (cols.some((c) => c < 0)) return row;
    const d = placeShift(p, Math.sign(num(row[cols[0]!])));
    return d ? row.map((c, j) => (cols.includes(j) ? shiftOffset(c, d[cols.indexOf(j)]!) : c)) : row;
  };
  return {
    ...part,
    ...table('nodes', columns(['posX', 'posY', 'posZ'])),
    ...table('camerasInternal', columns(['x', 'y', 'z'])),
    ...table('flexbodies', (row, p, header) => {
      const last = row[row.length - 1];
      const options = isJbeamObject(last) ? last : {};
      const from = isJbeamObject(options.pos) ? options.pos : {};
      const pos = by(from, p);
      if ((['x', 'y', 'z'] as const).every((k) => (pos[k] ?? 0) === (from[k] ?? 0))) return row;
      const cells = isJbeamObject(last) ? row.slice(0, -1) : [...row];
      while (cells.length < header.length) cells.push([]);
      return [...cells, { ...options, pos }];
    }),
    ...table('props', (row, p) =>
      row.map((cell, j) => {
        if (j !== row.length - 1 || !isJbeamObject(cell)) return cell;
        return Object.fromEntries(Object.entries(cell).map(([k, v]) => [k, /^baseTranslationGlobal/.test(k) && isJbeamObject(v) ? by(v, p) : v]));
      }),
    ),
  };
}

/**
 * Slot placing baked into the parts, so every reader of a set sees where its points really are: read
 * as they came, the MD-Series' wheels sat 1.3 m in front of its axle, and its rear axle 1.13 m ahead
 * of its place. All the parts that fit a slot are moved, the one fitted and the ones to swap it for,
 * and the settings taken off the row. A part that fits several slots with different settings (a lamp
 * on either side) can't be: those rows keep theirs, with what was handed down to them written out,
 * and the game does it.
 */
export function bakeSlotOffsets(parts: Readonly<Record<string, JbeamObject>>): Record<string, JbeamObject> {
  const names = Object.keys(parts);
  const rows = new Map(names.map((n) => [n, rowsOf(parts[n]!)]));
  if (!names.some((n) => parts[n]![PLACED] || rows.get(n)!.some((r) => Object.keys(r.options).some((k) => KEY.test(k))))) return { ...parts };
  const byType = new Map<string, string[]>();
  for (const n of names) for (const t of slotTypesOf(parts[n])) byType.set(t, [...(byType.get(t) ?? []), n]);
  const held = new Map([...rows.values()].flat().map((r) => [r, [...new Set([...r.accepts.flatMap((t) => byType.get(t) ?? []), ...(parts[r.def] ? [r.def] : [])])]] as const));
  const inSlots = new Set([...held.values()].flat());
  const roots = names.filter((n) => parts[n]![PLACED] || !inSlots.has(n));

  // A component set again further down is the one that counts (the MD-Series' mount height, set by the mount chosen).
  const vars = variableDefaults(Object.values(parts));
  const done = new Set<string>();
  for (const queue = [...roots]; queue.length; ) {
    const name = queue.shift()!;
    if (done.has(name) || !parts[name]) continue;
    done.add(name);
    for (const [k, v] of componentValues(parts[name])) vars.set(k, v);
    for (const r of rows.get(name)!) if (r.def) queue.push(r.def);
  }
  const num = (v: JbeamValue | undefined) => {
    const n = coordinate(v, vars);
    return Number.isFinite(n) ? n : 0;
  };

  // What each part is given, by every way to it.
  const given = new Map<string, Map<string, Place>>();
  const visit = (name: string, place: Place) => {
    const ways = given.get(name) ?? new Map<string, Place>();
    given.set(name, ways);
    const key = JSON.stringify(Object.entries(place).sort(([a], [b]) => a.localeCompare(b)));
    if (ways.has(key) || ways.size > 8) return;
    ways.set(key, place);
    for (const r of rows.get(name)!) for (const child of held.get(r)!) visit(child, handedDown(place, r.options, num));
  };
  for (const name of roots) visit(name, isJbeamObject(parts[name]![PLACED]) ? handedDown({}, parts[name]![PLACED], num) : {});
  for (const name of names) if (!given.has(name)) visit(name, {});

  // Left to the game: parts with several places or turned, what shares a slot with one, and what is in one.
  const asIs = new Set(names.filter((n) => given.get(n)!.size > 1 || placeShift([...given.get(n)!.values()][0]!, 1) === null));
  for (let before = -1; before !== asIs.size; ) {
    before = asIs.size;
    for (const [name, list] of rows) for (const r of list) if (asIs.has(name) || held.get(r)!.some((c) => asIs.has(c))) for (const c of held.get(r)!) asIs.add(c);
  }

  return Object.fromEntries(
    names.map((name) => {
      const { [PLACED]: _placed, ...body } = parts[name]!;
      if (asIs.has(name)) return [name, body];
      const place = [...given.get(name)!.values()][0]!;
      const out = Object.keys(place).length || ['nodes', 'flexbodies', 'props'].some((s) => Array.isArray(body[s]) && (body[s]).some((r) => (isJbeamObject(r) ? Object.keys(r) : Array.isArray(r) && isJbeamObject(r[r.length - 1]) ? Object.keys(r[r.length - 1] as JbeamObject) : []).some((k) => KEY.test(k)))) ? movedPart(body, place, num) : body;
      for (const r of rows.get(name)!) {
        const inIt = held.get(r)!;
        const below = handedDown(place, r.options, num);
        const bakedIn = inIt.length > 0 && !inIt.some((c) => asIs.has(c));
        const has = Object.keys(r.options).some((k) => KEY.test(k));
        // Nothing handed down: the row says it all as it is, formulas and all.
        if (bakedIn ? !has : !Object.keys(place).length) continue;
        const options = { ...without(r.options), ...(bakedIn ? {} : (below as JbeamObject)) };
        const table = [...(out[r.table] as JbeamValue[])];
        const row = table[r.index] as JbeamValue[];
        const cells = isJbeamObject(row[row.length - 1]) ? row.slice(0, -1) : row;
        table[r.index] = Object.keys(options).length ? [...cells, options] : cells;
        out[r.table] = table;
      }
      return [name, out];
    }),
  );
}
