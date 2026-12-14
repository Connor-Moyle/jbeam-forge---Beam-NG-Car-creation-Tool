import { isJbeamObject, type JbeamObject, type JbeamValue } from '../jbeam/parse';
import { readTable, type TableRecord } from '../jbeam/tables';
import type { System } from './schema';

/** Sections with an editor of their own (or that JBeam Forge writes from the model): not offered as a system. */
export const OWN_EDITORS: Readonly<Record<string, string>> = {
  information: 'Project settings', slotType: 'the part itself', slots: 'the parts list', slots2: 'the parts list', nodes: 'the JBeam workspace', beams: 'the JBeam workspace', triangles: 'the JBeam workspace',
  flexbodies: 'the parts list', refNodes: 'Generate',
};

export const isTable = (v: JbeamValue | undefined): v is JbeamValue[] => Array.isArray(v) && v.some((r) => Array.isArray(r) && r.length > 0 && r.every((c) => typeof c === 'string'));

/** A column that names a node ("id1:"), or several ("links:"). A group's ("[group]:") or another table's ("x:triggers2") don't. */
export const isNodeColumn = (col: string): boolean => col.endsWith(':') && !col.startsWith('[');

/** A name or number as text; nothing for what isn't one. */
export const textOf = (v: JbeamValue | undefined): string => (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '');

export interface Row {
  values: JbeamObject;
  options: JbeamObject;
}

/** A table's rows, each with everything that applies to it (options running down the table included). */
export function rowsOf(section: JbeamValue | undefined): { header: string[]; rows: Row[] } {
  if (!isTable(section)) return { header: [], rows: [] };
  try {
    const t = readTable(section);
    return { header: t.header, rows: t.records.map((r: TableRecord) => ({ values: r.values, options: r.options })) };
  } catch {
    return { header: [], rows: [] };
  }
}

/** Rows back into a table, every option on its own row: no value runs on into the next part's rows. */
export function tableOf(header: readonly string[], rows: readonly Row[]): JbeamValue[] {
  return [[...header], ...rows.map((r) => {
    const options = Object.keys(r.options).length ? r.options : null;
    const last = header.reduce((m, c, i) => (c in r.values ? i : m), -1);
    // Options count as such only past the last column, so every column is filled before them.
    const cells = header.slice(0, options ? header.length : last + 1).map((c) => r.values[c] ?? '');
    return options ? [...cells, options] : cells;
  })];
}

/** The nodes a row names. */
export function nodesOfRow(row: Row): string[] {
  return Object.entries(row.values).flatMap(([c, v]) => (!isNodeColumn(c) ? [] : typeof v === 'string' ? (v ? [v] : []) : Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []));
}

/** Every node a system names, in its tables and in its rails ("links:"). */
export function nodesOfSystem(s: Pick<System, 'sections'>): Set<string> {
  const out = new Set<string>();
  for (const v of Object.values(s.sections)) {
    if (Array.isArray(v)) for (const r of rowsOf(v).rows) for (const id of nodesOfRow(r)) out.add(id);
    else if (isJbeamObject(v)) walkNodes(v, (id) => (out.add(id), id));
  }
  return out;
}

/** Node names inside an object section: keys that end with a colon. */
function walkNodes(v: JbeamValue, to: (id: string) => string | null): JbeamValue {
  if (Array.isArray(v)) return v.map((x) => walkNodes(x, to));
  if (!isJbeamObject(v)) return v;
  return Object.fromEntries(
    Object.entries(v).map(([k, x]) => {
      // A latch names its nodes without the colon.
      if (k === 'couplerNodes' && isTable(x)) {
        const { header, rows } = rowsOf(x);
        return [k, tableOf(header, rows.map((r) => ({ ...r, values: Object.fromEntries(Object.entries(r.values).map(([c, y]) => [c, /^(force)?cid[12]$/i.test(c) && typeof y === 'string' ? (to(y) ?? y) : y])) })))];
      }
      if (!isNodeColumn(k)) return [k, walkNodes(x, to)];
      if (typeof x === 'string') return [k, to(x) ?? x];
      return [k, Array.isArray(x) ? x.map((y) => (typeof y === 'string' ? (to(y) ?? y) : walkNodes(y, to))) : x];
    }),
  );
}

/** Nodes renamed: every column that names one follows. */
export function renameInSections(sections: System['sections'], to: (id: string) => string): System['sections'] {
  return Object.fromEntries(
    Object.entries(sections).map(([name, v]) => {
      if (!isTable(v)) return [name, walkNodes(v, to)];
      const { header, rows } = rowsOf(v);
      if (!header.some(isNodeColumn)) return [name, v];
      const cell = (c: string, x: JbeamValue): JbeamValue => (!isNodeColumn(c) ? x : typeof x === 'string' ? to(x) : Array.isArray(x) ? x.map((y) => (typeof y === 'string' ? to(y) : y)) : x);
      return [name, tableOf(header, rows.map((r) => ({ ...r, values: Object.fromEntries(Object.entries(r.values).map(([c, x]) => [c, cell(c, x)])) })))];
    }),
  );
}

/** What of a system can go in the car: rows on nodes that aren't there are left out (the game drops the part's table over one). */
export function presentSections(sections: System['sections'], has: (id: string) => boolean): System['sections'] {
  const out: System['sections'] = {};
  for (const [name, v] of Object.entries(sections)) {
    if (isTable(v)) {
      const { header, rows } = rowsOf(v);
      const kept = rows.filter((r) => nodesOfRow(r).every(has));
      if (kept.length) out[name] = tableOf(header, kept);
    } else if (name === 'rails' && isJbeamObject(v)) {
      const kept = Object.entries(v).filter(([, r]) => !isJbeamObject(r) || !Array.isArray(r['links:']) || r['links:'].every((id) => typeof id !== 'string' || has(id)));
      if (kept.length) out[name] = Object.fromEntries(kept);
    } else out[name] = v;
  }
  return out;
}

const CHANGE: Readonly<Record<string, (a: number, b: number) => number>> = { '+': (a, b) => a + b, '*': (a, b) => a * b, '<': Math.min, '>': Math.max };
/** "$+cabinFilterCoef": a number the game works into the one the parts above gave. */
const changeOf = (key: string) => /^\$([+*<>])([A-Za-z_]\w*)$/.exec(key);

/** Two parts' settings as one part's, where either has numbers to work in (a door's "$+cabinFilterCoef" and its glass's). Null: neither has. */
function addUp(had: JbeamObject, add: JbeamObject): JbeamObject | null {
  if (![...Object.keys(had), ...Object.keys(add)].some(changeOf)) return null;
  const out: JbeamObject = { ...had };
  // Plain values first: what's worked into them follows, whichever part said it.
  for (const [k, v] of Object.entries(add)) if (!changeOf(k)) out[k] = mergeSection(isJbeamObject(had[k] ?? null) ? had[k] : undefined, v);
  for (const [k, v] of [...Object.entries(add)]) {
    const op = changeOf(k);
    if (op) out[k] = typeof v === 'number' && typeof out[k] === 'number' ? round(CHANGE[op[1]!]!(out[k], v)) : v;
  }
  for (const [k, v] of Object.entries(out)) {
    const op = changeOf(k);
    const base = op && out[op[2]!];
    if (!op || typeof v !== 'number' || typeof base !== 'number') continue;
    out[op[2]!] = round(CHANGE[op[1]!]!(base, v));
    delete out[k];
  }
  return out;
}
const round = (x: number) => Math.round(x * 1e6) / 1e6;

/**
 * The plain values other parts work numbers into, taken out to go in the main part: the game adds to
 * what the parts above gave, and a part read before the one with the value adds to nothing.
 */
export function basesFirst<S extends { sections: System['sections'] }>(systems: readonly S[]): { first: System['sections']; systems: S[] } {
  const changed = new Set(systems.flatMap((s) => Object.entries(s.sections).flatMap(([name, v]) => (isJbeamObject(v) ? Object.keys(v).flatMap((k) => (changeOf(k) ? [`${name}:${changeOf(k)![2]}`] : [])) : []))));
  const first: System['sections'] = {};
  if (!changed.size) return { first, systems: [...systems] };
  return {
    systems: systems.map((s) => ({
      ...s,
      sections: Object.fromEntries(
        Object.entries(s.sections).flatMap(([name, v]): [string, JbeamValue][] => {
          if (!isJbeamObject(v)) return [[name, v]];
          const bases = Object.entries(v).filter(([k, x]) => typeof x === 'number' && changed.has(`${name}:${k}`));
          if (!bases.length) return [[name, v]];
          first[name] = { ...(first[name] as JbeamObject | undefined), ...Object.fromEntries(bases) };
          const rest = Object.entries(v).filter(([k]) => !bases.some(([b]) => b === k));
          return rest.length ? [[name, Object.fromEntries(rest)]] : [];
        }),
      ),
    })),
    first,
  };
}

/** A section added to one the part already has: rows after its rows, settings over its settings. */
export function mergeSection(had: JbeamValue | undefined, add: JbeamValue): JbeamValue {
  if (had === undefined) return add;
  if (isTable(had) && isTable(add)) {
    const [a, b] = [rowsOf(had), rowsOf(add)];
    const header = [...a.header, ...b.header.filter((c) => !a.header.includes(c))];
    return tableOf(header, [...a.rows, ...b.rows]);
  }
  if (isJbeamObject(had) && isJbeamObject(add)) return addUp(had, add) ?? Object.fromEntries([...new Set([...Object.keys(had), ...Object.keys(add)])].map((k) => [k, k in add ? mergeSection(isJbeamObject(had[k] ?? null) ? had[k] : undefined, add[k]!) : had[k]!]));
  return add;
}

/** The tables whose rows go by a name: a system's row of that name changes the game's. */
const NAMED: Readonly<Record<string, string>> = { powertrain: 'name', energyStorage: 'name' };
export const rowKey = (section: string, name: string) => `${section}:${name}`;

/**
 * The systems' changes to a fitted engine, gearbox or suspension, made in its own parts: the game reads
 * those after the body, so the same device set on the body would lose. `used` collects what found its
 * place; the rest is the car's own and goes in the part that carries it.
 */
export function overrideParts<P extends Record<string, JbeamObject>>(parts: P, systems: readonly Pick<System, 'sections' | 'off' | 'remove' | 'replaces'>[], used: Set<string>): P {
  const on = systems.filter((s) => !s.off && (s.replaces || s.remove?.length));
  if (!on.length) return parts;
  const gone = new Set(on.flatMap((s) => s.remove ?? []));
  // An engine's settings are spread over its parts (the intake and the ECU add to them): the first part
  // that has them takes the whole change, the others keep theirs but for what was changed here.
  const main = new Map<string, JbeamObject>();
  for (const body of Object.values(parts)) for (const [name, v] of Object.entries(body)) if (isJbeamObject(v) && !main.has(name)) main.set(name, v);
  return Object.fromEntries(
    Object.entries(parts).map(([part, body]) => {
      let next = body;
      const put = (name: string, v: JbeamValue) => (next = { ...next, [name]: v });
      for (const [section, key] of Object.entries(NAMED)) {
        if (!isTable(next[section])) continue;
        const t = rowsOf(next[section]);
        let changed = false;
        const rows = t.rows.flatMap((r) => {
          const name = r.values[key];
          if (typeof name !== 'string') return [r];
          if (gone.has(name)) {
            changed = true;
            return [];
          }
          for (const s of on.filter((x) => x.replaces)) {
            const mine = rowsOf(s.sections[section]).rows.find((x) => x.values[key] === name);
            if (!mine) continue;
            used.add(rowKey(section, name));
            changed = true;
            r = { values: { ...r.values, ...mine.values }, options: mine.options };
          }
          return [r];
        });
        if (changed) put(section, tableOf(t.header, rows));
      }
      for (const s of on.filter((x) => x.replaces))
        for (const [name, v] of Object.entries(s.sections)) {
          const had = next[name];
          if (!isJbeamObject(v) || !isJbeamObject(had ?? null)) continue;
          used.add(name);
          const first = main.get(name)!;
          if (body[name] === first) put(name, v);
          else put(name, Object.fromEntries(Object.entries(had as JbeamObject).map(([k, x]) => [k, k in v && JSON.stringify(v[k]) !== JSON.stringify(first[k]) ? v[k]! : x])));
        }
      return [part, next];
    }),
  ) as P;
}

/** A system less what went into the fitted sets. */
export function withoutUsed(sections: System['sections'], used: ReadonlySet<string>): System['sections'] {
  return Object.fromEntries(
    Object.entries(sections).flatMap(([name, v]) => {
      if (used.has(name)) return [];
      const key = NAMED[name];
      if (!key || !isTable(v)) return [[name, v]];
      const { header, rows } = rowsOf(v);
      const left = rows.filter((r) => !used.has(rowKey(name, textOf(r.values[key]))));
      return left.length ? [[name, tableOf(header, left)]] : [];
    }),
  );
}
