#!/usr/bin/env tsx
/**
 * What the game's own cars and its Lua let each jbeam section, powertrain device, controller and
 * energy store be told: setting names, their types, the values a choice has and a typical number.
 * Names and middle values only, for the Systems editor's lists (no part is copied).
 *
 * Usage: npm run systems:build [-- --dir=<install>]
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { withZip } from '../src/main/beamng/zip';
import { isJbeamObject, parseJbeam, type JbeamObject, type JbeamValue } from '../src/shared/jbeam/parse';
import { readTable } from '../src/shared/jbeam/tables';
import { textOf } from '../src/shared/systems/sections';
import { describeInstall, resolveInstallDir } from './lib/installDir';

interface Seen {
  n: number;
  types: Map<string, number>;
  numbers: number[];
  words: Map<string, number>;
}
type Keys = Map<string, Seen>;
interface Thing {
  n: number;
  row: Keys;
  data: Keys;
}

const install = await resolveInstallDir(process.argv.slice(2));
console.log(`BeamNG install: ${describeInstall(install)}`);
const vehicles = join(install.dir, 'content', 'vehicles');

const note = (keys: Keys, key: string, v: JbeamValue | undefined) => {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(key)) return;
  const s = keys.get(key) ?? { n: 0, types: new Map<string, number>(), numbers: [] as number[], words: new Map<string, number>() };
  keys.set(key, s);
  if (v === undefined) return;
  s.n++;
  // A "$variable" or "$=…" stands for a number.
  const t = typeof v === 'number' || (typeof v === 'string' && (v.startsWith('$') || v === 'FLT_MAX')) ? 'number' : typeof v === 'boolean' ? 'boolean' : typeof v === 'string' ? 'text' : Array.isArray(v) ? 'list' : 'object';
  s.types.set(t, (s.types.get(t) ?? 0) + 1);
  if (typeof v === 'number') s.numbers.push(v);
  if (t === 'text' && (v as string).length <= 40) s.words.set(v as string, (s.words.get(v as string) ?? 0) + 1);
};
const thing = (m: Map<string, Thing>, name: string): Thing => {
  const t = m.get(name) ?? { n: 0, row: new Map(), data: new Map() };
  m.set(name, t);
  return t;
};

const tables = new Map<string, { n: number; headers: Map<string, number>; keys: Keys; cells: Keys }>();
const objects = new Map<string, Thing>();
const devices = new Map<string, Thing>();
const controllers = new Map<string, Thing>();
const storages = new Map<string, Thing>();

const rows = (v: JbeamValue | undefined) => {
  try {
    return v === undefined ? [] : readTable(v).records;
  } catch {
    return [];
  }
};

for (const zipName of (await readdir(vehicles)).filter((f) => /\.zip$/i.test(f)).sort()) {
  await withZip(join(vehicles, zipName), async (zip) => {
    const parts: JbeamObject[] = [];
    for (const e of await zip.entries()) {
      if (!/\.jbeam$/i.test(e.name)) continue;
      const text = await zip.readText(e.name);
      try {
        const doc = parseJbeam(text).value;
        if (isJbeamObject(doc)) for (const p of Object.values(doc)) if (isJbeamObject(p)) parts.push(p);
      } catch {
        // a file the game skips too
      }
    }
    // A device's settings may sit in another part of the car than its row.
    const named = new Map<string, Thing>();
    const take = (m: Map<string, Thing>, type: JbeamValue | undefined, name: JbeamValue | undefined, options: JbeamObject) => {
      if (typeof type !== 'string') return;
      const t = thing(m, type);
      t.n++;
      for (const [k, v] of Object.entries(options)) if (k !== 'name') note(t.row, k, v);
      if (typeof name === 'string') named.set(name, t);
    };
    for (const p of parts) {
      for (const r of rows(p.powertrain)) take(devices, r.values.type, r.values.name, r.options);
      for (const r of rows(p.energyStorage)) take(storages, r.values.type, r.values.name, r.options);
      for (const r of rows(p.controller)) take(controllers, r.values.fileName, r.options.name ?? textOf(r.values.fileName).split('/').pop()!, r.options);
    }
    for (const p of parts)
      for (const [section, v] of Object.entries(p)) {
        const owner = named.get(section);
        if (isJbeamObject(v)) {
          const t = owner ?? thing(objects, section);
          if (!owner) t.n++;
          for (const [k, x] of Object.entries(v)) note(t.data, k, x);
        } else if (Array.isArray(v)) {
          let table;
          try {
            table = readTable(v);
          } catch {
            continue;
          }
          const t = tables.get(section) ?? { n: 0, headers: new Map<string, number>(), keys: new Map<string, Seen>(), cells: new Map<string, Seen>() };
          tables.set(section, t);
          t.n++;
          const h = JSON.stringify(table.header);
          t.headers.set(h, (t.headers.get(h) ?? 0) + 1);
          for (const r of table.records) {
            for (const [k, x] of Object.entries(r.options)) note(t.keys, k, x);
            for (const [k, x] of Object.entries(r.values)) note(t.cells, k.replace(/[^A-Za-z0-9_]/g, ''), x);
          }
        }
      }
  });
}

// What the game's Lua reads that no car of its own sets.
async function fromLua(dir: string, into: Map<string, Thing>, nested = false) {
  const root = join(install.dir, 'lua', 'vehicle', dir);
  for (const e of await readdir(root, { withFileTypes: true, recursive: true })) {
    if (!e.isFile() || !e.name.endsWith('.lua')) continue;
    const path = join(e.parentPath, e.name);
    const name = (nested ? relative(root, path).replace(/\\/g, '/') : e.name).replace(/\.lua$/, '');
    if (/template|demo|dummy/i.test(name)) continue;
    const t = thing(into, name);
    for (const m of (await readFile(path, 'utf8')).matchAll(/\bjbeamData\.([A-Za-z_]\w*)/g)) note(t.data, m[1]!, undefined);
  }
}
await fromLua('powertrain', devices);
await fromLua('energyStorage', storages);
await fromLua('controller', controllers, true);

const keysOf = (keys: Keys, least = 1) =>
  Object.fromEntries(
    [...keys]
      .filter(([, s]) => s.n === 0 || s.n >= least)
      .sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0]))
      .slice(0, 120)
      .map(([k, s]) => {
        const type = [...s.types].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'any';
        const sorted = [...s.numbers].sort((a, b) => a - b);
        const words = [...s.words].filter(([w, n]) => n >= 2 && !/\.(dae|png|dds|wav|ogg)$/i.test(w)).sort((a, b) => b[1] - a[1]).map(([w]) => w);
        return [k, { type, n: s.n, ...(type === 'number' && sorted.length ? { typical: sorted[Math.floor(sorted.length / 2)] } : {}), ...(type === 'text' && words.length && words.length <= 24 ? { choices: words } : {}) }];
      }),
  );
const things = (m: Map<string, Thing>) => Object.fromEntries([...m].sort((a, b) => a[0].localeCompare(b[0])).map(([name, t]) => [name, { n: t.n, row: keysOf(t.row), data: keysOf(t.data) }]));

const out = {
  source: `BeamNG.drive ${install.version ?? ''}`.trim(),
  tables: Object.fromEntries([...tables].filter(([, t]) => t.n >= 1).sort((a, b) => b[1].n - a[1].n).map(([name, t]) => [name, { n: t.n, header: JSON.parse([...t.headers].sort((a, b) => b[1] - a[1])[0]![0]) as string[], cells: keysOf(t.cells), keys: keysOf(t.keys, 2) }])),
  objects: Object.fromEntries([...objects].sort((a, b) => b[1].n - a[1].n).map(([name, t]) => [name, { n: t.n, data: keysOf(t.data) }])),
  devices: things(devices),
  controllers: things(controllers),
  storages: things(storages),
};
await writeFile(join('src', 'shared', 'systems', 'gameSystems.json'), `${JSON.stringify(out)}\n`);
console.log(`${tables.size} tables, ${objects.size} objects, ${devices.size} devices, ${controllers.size} controllers, ${storages.size} stores`);
