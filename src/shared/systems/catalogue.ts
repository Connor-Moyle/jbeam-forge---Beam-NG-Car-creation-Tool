import type { JbeamObject, JbeamValue } from '../jbeam/parse';
import game from './gameSystems.json';
import { isNodeColumn, isTable, OWN_EDITORS, rowsOf, tableOf, textOf } from './sections';
import type { System } from './schema';

/** Everything the game's own cars and Lua say a section can hold (built by `npm run systems:build`), and how to start one. */

export interface Setting {
  type: 'number' | 'text' | 'boolean' | 'list' | 'object' | 'any';
  /** How many of the game's parts set it; 0 = only its Lua reads it. */
  n: number;
  typical?: number;
  choices?: string[];
}
export type Settings = Record<string, Setting>;
interface Thing {
  n: number;
  row: Settings;
  data: Settings;
}
interface TableInfo {
  n: number;
  header: string[];
  cells: Settings;
  keys: Settings;
}

const G = game as unknown as { source: string; tables: Record<string, TableInfo>; objects: Record<string, { n: number; data: Settings }>; devices: Record<string, Thing>; controllers: Record<string, Thing>; storages: Record<string, Thing> };
export const GAME_SOURCE = G.source;

/** "lsdLockCoef" → "Lsd lock coef"; a controller's path is dropped. */
export function plain(name: string): string {
  const words = name.split('/').pop()!.replace(/[[\]:]/g, '').replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').toLowerCase().trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** What the sections do, for the ones worth a sentence. The rest go by their name. */
const ABOUT: Readonly<Record<string, string>> = {
  powertrain: 'Devices that make or pass on torque, each turned by the one named as its input.', controller: 'The game’s Lua controllers this part runs (stability control, gauges, levers, air brakes).',
  energyStorage: 'Fuel tanks, batteries, nitrous and air tanks the engines and devices draw on.', torsionbars: 'Hold the angle between two pairs of nodes: anti-roll bars, hinges’ stiffness.',
  torsionHydros: 'Torsion bars the game turns by an input: steering columns, flaps.', hydros: 'Beams whose length follows an input.', rails: 'Lines of nodes that others slide along.', rails2: 'Lines of nodes that others slide along, newer form.',
  slidenodes: 'Nodes that slide on a rail.', thrusters: 'Push along two nodes while their control is on: rockets, jets, fans.', rotators: 'A wheel of nodes a powertrain device can turn: rollers, propellers, winches.',
  ties: 'Beams made in play between a node and whatever is near: winches, straps.', quads: 'Four-cornered collision faces.', triggers2: 'Clickable boxes.', triggerEventLinks2: 'What a click on a trigger does.', mirrors: 'Meshes the game draws a reflection on.',
  soundscape: 'The car’s horn, signals and cabin sounds.', props: 'Meshes that turn or slide with one of the game’s values.', glowMap: 'Materials that light up with a value.', pressureWheels: 'Wheels with air in their tyres.',
  powertrainHydros: 'Hydraulic cylinders run by a powertrain pump.', cargoStorage: 'Space for the career mode’s cargo.', airbagBeamData: 'Beams an air suspension’s bags push.', airbagCrossFlow: 'Air let across between bags.', powertrainDamage: 'Which damage a device reports.',
  turbocharger: 'A turbo on the engine that names it.', supercharger: 'A supercharger on the engine that names it.', n2o: 'A nitrous kit on the engine that names it.', vehicleController: 'How the car shifts and drives.', soundConfig: 'The engine’s sound.', soundConfigExhaust: 'The exhaust’s sound.',
  input: 'How the steering and pedals answer.', electrics: 'Values the car’s electrics start with or smooth.', components: 'Ready-made gadgets: sirens, screens, light patterns.', sounds: 'The part’s own sounds.',
};

export type StarterGroup = 'Powertrain' | 'Controllers' | 'Tanks and batteries' | 'Tables' | 'Other settings';
export interface Starter {
  id: string;
  group: StarterGroup;
  label: string;
  about: string;
  /** How many of the game's parts have one. */
  n: number;
}

let all: Starter[] | null = null;
export function starters(): readonly Starter[] {
  return (all ??= [
    ...Object.entries(G.devices).map(([k, t]): Starter => ({ id: `device:${k}`, group: 'Powertrain', label: plain(k), about: `A powertrain device of type ${k}.`, n: t.n })),
    ...Object.entries(G.storages).map(([k, t]): Starter => ({ id: `storage:${k}`, group: 'Tanks and batteries', label: plain(k), about: `An energy store of type ${k}.`, n: t.n })),
    ...Object.entries(G.controllers).map(([k, t]): Starter => ({ id: `controller:${k}`, group: 'Controllers', label: plain(k), about: `The game’s controller ${k}.`, n: t.n })),
    ...Object.entries(G.tables).filter(([k]) => !(k in OWN_EDITORS) && !['powertrain', 'controller', 'energyStorage'].includes(k)).map(([k, t]): Starter => ({ id: `table:${k}`, group: 'Tables', label: plain(k), about: ABOUT[k] ?? `The jbeam table ${k}.`, n: t.n })),
    ...Object.entries(G.objects).filter(([k]) => !(k in OWN_EDITORS) && !(k in G.devices)).map(([k, t]): Starter => ({ id: `object:${k}`, group: 'Other settings', label: plain(k), about: ABOUT[k] ?? `The jbeam section ${k}.`, n: t.n })),
  ].sort((a, b) => a.group.localeCompare(b.group) || b.n - a.n || a.label.localeCompare(b.label)));
}

export const aboutSection = (name: string): string => ABOUT[name] ?? '';

/** The settings most of the game's own ones have, with their usual values: a start that works. */
function usual(settings: Settings, of: number): JbeamObject {
  const out: JbeamObject = {};
  for (const [k, s] of Object.entries(settings)) {
    if (!of || s.n < of * 0.4) continue;
    const v = startValue(s);
    if (s.type === 'number' || s.type === 'boolean' || (s.type === 'text' && s.choices)) out[k] = v;
  }
  return out;
}

export function startValue(s: Setting | undefined): JbeamValue {
  switch (s?.type) {
    case 'number':
      return s.typical ?? 0;
    case 'boolean':
      return true;
    case 'list':
      return [];
    case 'object':
      return {};
    default:
      return s?.choices?.[0] ?? '';
  }
}

export interface StartContext {
  /** Section and device names the car already has. */
  taken: ReadonlySet<string>;
  /** Nodes picked in edit mode, for the node columns. */
  nodes: readonly string[];
  /** A device already there to take the new one's input from. */
  input?: string;
}

const free = (base: string, taken: ReadonlySet<string>) => {
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}${i}`)) return `${base}${i}`;
};

/** An empty row for a table: the picked nodes in its node columns, the game's usual values in the others. */
export function newRow(section: string, header: readonly string[], nodes: readonly string[]): { values: JbeamObject; options: JbeamObject } {
  const cells = G.tables[section]?.cells ?? {};
  let at = 0;
  const values = Object.fromEntries(
    header.map((c): [string, JbeamValue] => {
      if (c.endsWith('s:') || c === 'links:') return [c, isNodeColumn(c) ? nodes.slice(at) : []];
      if (isNodeColumn(c)) return [c, nodes[at++] ?? ''];
      if (c.startsWith('[')) return [c, []];
      return [c, startValue(cells[c.replace(/[^A-Za-z0-9_]/g, '')])];
    }),
  );
  const t = G.tables[section];
  return { values, options: t && !['controller', 'powertrain'].includes(section) ? usual(t.keys, t.n) : {} };
}

/** The sections a starter begins with. */
export function start(id: string, ctx: StartContext): { label: string; sections: System['sections'] } {
  const i = id.indexOf(':');
  const [kind, name] = [id.slice(0, i), id.slice(i + 1)];
  const label = plain(name);
  if (kind === 'device') {
    const t = G.devices[name]!;
    const own = free(name, ctx.taken);
    const data = Object.fromEntries(Object.entries(usual(t.data, t.n)).filter(([k]) => !['type', 'name', 'inputName', 'inputIndex'].includes(k)));
    return { label, sections: { powertrain: tableOf(['type', 'name', 'inputName', 'inputIndex'], [{ values: { type: name, name: own, inputName: ctx.input ?? 'dummy', inputIndex: ctx.input ? 1 : 0 }, options: usual(t.row, t.n) }]), ...(Object.keys(data).length ? { [own]: data } : {}) } };
  }
  if (kind === 'storage') {
    const own = free(name, ctx.taken);
    return { label, sections: { energyStorage: [['type', 'name'], [name, own]], [own]: usual(G.storages[name]!.data, G.storages[name]!.n) } };
  }
  if (kind === 'controller') {
    const t = G.controllers[name]!;
    const own = free(name.split('/').pop()!, ctx.taken);
    const data = usual(t.data, t.n);
    return { label, sections: { controller: tableOf(['fileName'], [{ values: { fileName: name }, options: { ...usual(t.row, t.n), ...(own !== name ? { name: own } : {}) } }]), ...(Object.keys(data).length ? { [own]: data } : {}) } };
  }
  if (kind === 'table') return { label, sections: { [name]: tableOf(G.tables[name]!.header, [newRow(name, G.tables[name]!.header, ctx.nodes)]) } };
  return { label, sections: { [name]: usual(G.objects[name]!.data, G.objects[name]!.n) } };
}

/** name → what gives it meaning: a device, an energy store or a controller named in one of these tables. */
function owners(sections: readonly System['sections'][]): Map<string, Thing> {
  const out = new Map<string, Thing>();
  for (const s of sections) {
    for (const [table, things] of [['powertrain', G.devices], ['energyStorage', G.storages]] as const) for (const r of rowsOf(s[table]).rows) if (typeof r.values.name === 'string' && things[textOf(r.values.type)]) out.set(r.values.name, things[textOf(r.values.type)]!);
    for (const r of rowsOf(s.controller).rows) {
      const file = textOf(r.values.fileName);
      if (G.controllers[file]) out.set(typeof r.options.name === 'string' ? r.options.name : file.split('/').pop()!, G.controllers[file]);
    }
  }
  return out;
}

/** The settings an object section knows, by what on the car it belongs to. */
export function settingsFor(name: string, car: readonly System['sections'][]): Settings {
  return owners(car).get(name)?.data ?? G.objects[name]?.data ?? {};
}

/** A table's columns and the settings its rows can carry (a device's row: that device's). */
export function tableSettings(section: string, row?: { values: JbeamObject }): { cells: Settings; options: Settings } {
  const t = G.tables[section];
  const things = section === 'powertrain' ? G.devices[textOf(row?.values.type)] : section === 'energyStorage' ? G.storages[textOf(row?.values.type)] : section === 'controller' ? G.controllers[textOf(row?.values.fileName)] : undefined;
  return { cells: t?.cells ?? {}, options: things ? { ...things.row, ...Object.fromEntries(Object.entries(things.data).filter(([k]) => !(k in things.row) && section === 'powertrain')) } : (t?.keys ?? {}) };
}

/** Names in use: sections, devices, stores. */
export function namesIn(car: readonly System['sections'][]): Set<string> {
  const out = new Set<string>();
  for (const s of car)
    for (const [k, v] of Object.entries(s)) {
      if (!isTable(v)) out.add(k);
      if (k === 'powertrain' || k === 'energyStorage') for (const r of rowsOf(v).rows) if (typeof r.values.name === 'string') out.add(r.values.name);
    }
  return out;
}

/** The car's powertrain devices, engine first as they come: what a new one can be turned by. */
export function devicesIn(car: readonly System['sections'][]): { name: string; type: string; input: string }[] {
  return car.flatMap((s) => rowsOf(s.powertrain).rows.flatMap((r) => (typeof r.values.name === 'string' ? [{ name: r.values.name, type: textOf(r.values.type), input: textOf(r.values.inputName) }] : [])));
}

/** What's wrong with the car's systems, in plain words: devices turned by nothing, names used twice, rows on missing nodes. */
export function systemProblems(systems: readonly System[], others: readonly System['sections'][], hasNode: (id: string) => boolean): { id: string; text: string }[] {
  const on = systems.filter((s) => !s.off);
  const out: { id: string; text: string }[] = [];
  const devices = devicesIn([...others, ...on.map((s) => s.sections)]);
  const names = new Set(devices.map((d) => d.name));
  const count = new Map<string, number>();
  // One of the fitted sets' own devices changed here is the same device, not a second one.
  for (const d of devicesIn(on.map((s) => s.sections))) count.set(d.name, (count.get(d.name) ?? 0) + 1);
  for (const s of on) {
    for (const d of devicesIn([s.sections])) {
      if (d.input && d.input !== 'dummy' && !names.has(d.input)) out.push({ id: s.id, text: `${s.label}: ${d.name} is turned by ${d.input}, which isn’t on the car.` });
      if (d.input === d.name) out.push({ id: s.id, text: `${s.label}: ${d.name} is set to turn itself.` });
      if ((count.get(d.name) ?? 0) > 1) out.push({ id: s.id, text: `${s.label}: two devices are called ${d.name}; the game keeps one.` });
    }
    for (const [name, v] of Object.entries(s.sections)) {
      if (name in OWN_EDITORS) out.push({ id: s.id, text: `${s.label}: ${name} is edited in ${OWN_EDITORS[name]}; it’s left out of the car here.` });
      if (!isTable(v)) continue;
      // The game's own cars carry rows for parts that may not be fitted (a manual shifter's), marked optional.
      const bad = rowsOf(v).rows.filter((r) => r.options.optional !== true && Object.entries(r.values).some(([c, x]) => isNodeColumn(c) && (Array.isArray(x) ? x.some((y) => typeof y === 'string' && !hasNode(y)) : typeof x === 'string' && !hasNode(x)))).length;
      if (bad) out.push({ id: s.id, text: `${s.label}: ${bad} row${bad === 1 ? '' : 's'} of ${name} name${bad === 1 ? 's' : ''} a node that isn’t there; left out of the car.` });
    }
  }
  return out;
}

