import { flexMeshes, propMeshes } from '../beamng/cutSets';
import { isJbeamObject, parseJbeam, type JbeamObject } from '../jbeam/parse';
import { slotTypesOf } from '../jbeam/slots';
import { partTitleOf, slotRows } from '../suspension/options';

/**
 * A stock car's configurations: which of its hundreds of parts are on the car in one of them, and
 * so which of its meshes are. A model file holds every part the car can have, all in one place.
 */

/** A car's configurations, for a list to pick from. */
export interface GameCar {
  model: string;
  name: string;
  configs: { file: string; name: string }[];
}

export interface ConfigPart {
  part: string;
  title: string;
  slot: string;
  /** Row index of the part it's on; null for the car's main part. */
  on: number | null;
  meshes: string[];
}

export interface CarConfig {
  model: string;
  /** File name without its ending; null: the car with every slot at its default. */
  file: string | null;
  name: string;
  parts: ConfigPart[];
  /** Every mesh any of the car's own parts uses, on it in this configuration or not. */
  known: string[];
}

/** What a .pc picks: by slot, or by the slot's place in the car ("/body/seat_FL/"). The oldest are a bare list of slots. */
export function readPc(text: string): { main: string | null; picks: Map<string, string> } {
  const v = parseJbeam(text).value;
  if (!isJbeamObject(v)) throw new Error('This isn’t a configuration file.');
  const parts = isJbeamObject(v.parts ?? null) ? (v.parts as JbeamObject) : v;
  return {
    main: typeof v.mainPartName === 'string' ? v.mainPartName : null,
    picks: new Map(Object.entries(parts).filter((e): e is [string, string] => typeof e[1] === 'string')),
  };
}

/** The parts on the car, from its main part down: what the configuration picks for each slot, else the slot's default. */
export function partsOfConfig(main: string, picks: ReadonlyMap<string, string>, find: (name: string) => JbeamObject | undefined, max = 2000): ConfigPart[] {
  const out: ConfigPart[] = [];
  const add = (name: string, slot: string, on: number | null, path: string, above: readonly string[]) => {
    const body = find(name);
    // A part in itself would never end.
    if (!body || out.length >= max || above.includes(name)) return;
    const at = out.push({ part: name, title: partTitleOf(body, name), slot, on, meshes: [...new Set([...flexMeshes(body), ...propMeshes(body)])] }) - 1;
    for (const row of slotRows(body)) {
      const here = `${path}${row.key}/`;
      const pick = picks.get(here) ?? picks.get(row.key);
      const next = pick === undefined ? row.def : pick === 'none' ? '' : pick;
      if (next) add(find(next) ? next : row.def, row.key, at, here, [...above, name]);
    }
  };
  add(main, 'main', null, '/', []);
  return out;
}

/** The car's main part: the one its file names, else the one in the slot every car starts from. */
export function mainPart(own: ReadonlyMap<string, JbeamObject>, named: string | null): string | null {
  if (named && own.has(named)) return named;
  return [...own].find(([, b]) => slotTypesOf(b).includes('main'))?.[0] ?? null;
}

/**
 * Which of these meshes the configuration leaves off the car. Told by name; the game numbers a
 * mesh used twice, and an import may have. One the car's parts never name (the user's own) stays.
 */
export function leftOff(config: Pick<CarConfig, 'parts' | 'known'>, meshes: readonly { key: string; name: string }[]): string[] {
  const on = new Set(config.parts.flatMap((p) => p.meshes.map((m) => m.toLowerCase())));
  const known = new Set(config.known.map((m) => m.toLowerCase()));
  return meshes.flatMap(({ key, name }) => {
    const n = name.toLowerCase();
    const base = known.has(n) ? n : n.replace(/[._-]?\d{1,3}$/, '');
    return known.has(base) && !on.has(n) && !on.has(base) ? [key] : [];
  });
}

/** The car a model came from, by its meshes' names: the one that knows most of them, if it knows at least a third. */
export function carOfMeshes(names: readonly string[], cars: Iterable<{ model: string; known: ReadonlySet<string> }>): string | null {
  let best: { model: string; n: number } | null = null;
  for (const c of cars) {
    const n = names.filter((m) => c.known.has(m.toLowerCase())).length;
    if (n && (!best || n > best.n)) best = { model: c.model, n };
  }
  return best && best.n >= Math.max(1, names.length / 3) ? best.model : null;
}
