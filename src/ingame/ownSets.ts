import { step } from './steps';
import { declaredSlotTypes, flexMeshes, indexDae, meshSources, planSets, safe, subsetDae, suspensionRoots, type CarInfo, type DaeDoc, type MeshCopy, withWheelExtras } from '@shared/beamng/cutSets';
import { GAME_SETS, setFolder, setFromFile } from '@shared/content/sets';
import { drivenChoices, gearParts, gearRoots, type GearKind } from '@shared/ingame/runningGear';
import type { SuspensionSet } from '@shared/ipc-contract';
import { carriedSections, openValues, seated, slotOptions, slotVariables, withValues, type Seated } from '@shared/ingame/carried';
import { movedMeshes } from '@shared/systems/meshes';
import type { System } from '@shared/systems/schema';
import { isJbeamObject, parseJbeam, type JbeamObject, type JbeamValue } from '@shared/jbeam/parse';
import { firstSlotType } from '@shared/jbeam/slots';
import { isEnginePart, isGearboxPart } from '@shared/powertrain/specs';
import type { SetChoices } from '@shared/suspension/options';
import { gameFile } from './gameFile';
import type { GameVehicle } from './platform';
import { CarFileSchema, type CarFile } from '@shared/project/schema';

/**
 * The driven car's own suspensions, engine and gearbox, cut out of the game's files where they are
 * and put with the sets the desktop app sends: the copy of the car drives on them, and the
 * Suspension and Engine pickers offer them to any other project in the game.
 */

type Lua = <T>(channel: string, req?: unknown) => Promise<T>;

export interface DrivenGear {
  sets: { kind: GearKind; set: SuspensionSet; choices: SetChoices }[];
  /** The car's parts the sets take the place of. */
  parts: Set<string>;
}

const COMMON = '/vehicles/common/';
const BATCH = 60;
const dirOf = (p: string) => p.slice(0, p.lastIndexOf('/') + 1);
const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

interface Parts {
  parts: Map<string, JbeamObject>;
  from: Map<string, string>;
}

/** The game's own dummy sitting in a seat: the export seats one itself, so a copied one would be there twice. */
export const isOccupant = (path: string | undefined) => /\/seat_occupant[^/]*\//.test(path ?? '');

async function readParts(lua: Lua, files: readonly string[]): Promise<Parts> {
  const parts = new Map<string, JbeamObject>();
  const from = new Map<string, string>();
  for (let i = 0; i < files.length; i += BATCH) {
    const some = files.slice(i, i + BATCH);
    const texts = list<string | false>(await lua('fs:readMany', { paths: some }));
    some.forEach((path, k) => {
      const text = texts[k];
      if (!text) return;
      try {
        const doc = parseJbeam(text).value;
        if (!isJbeamObject(doc)) return;
        for (const [name, body] of Object.entries(doc))
          if (isJbeamObject(body) && !parts.has(name)) {
            parts.set(name, body);
            from.set(name, path);
          }
      } catch {
        // a file the game itself would skip
      }
    });
  }
  return { parts, from };
}

/** Its name and maker, as far as the game's files say (names there are often keys to a translation). */
async function infoOf(lua: Lua, car: GameVehicle): Promise<CarInfo> {
  try {
    const info = parseJbeam(await lua<string>('fs:read', { path: `${car.dir}info.json` })).value;
    if (isJbeamObject(info)) {
      const text = (v: unknown) => (typeof v === 'string' && !v.startsWith('vehiclesData.') ? v : '');
      return { name: [text(info.Brand), text(info.Name) || car.model].filter(Boolean).join(' '), brand: text(info.Brand), ...(text(info.Type) ? { type: text(info.Type) } : {}) };
    }
  } catch {
    // no info.json
  }
  return { name: car.model, brand: '' };
}

/** The car as it can be opened: its gear as sets, and one model with only what this configuration draws. */
export interface DrivenCar {
  gear: DrivenGear | null;
  /** The model's path; null when none of the car's models could be read. */
  model: string | null;
  /** What else its parts say (lights, gauges, horn, tanks…), by part. */
  carried: { part: string; sections: System['sections'] }[];
  /** Who sits where. */
  seats?: Seated[];
  /** Its own Lua, input actions and key maps. */
  files?: CarFile[];
}

/**
 * A car's model file holds every variant there is (the Covet's: 449 meshes, a trailer and a pickup
 * bed among them). Opened whole it had the panel drawing all of them, and the mod shipping them.
 */
export async function cutDrivenCar(lua: Lua, car: GameVehicle, stamp = Date.now().toString(36)): Promise<DrivenCar> {
  const daes = await readDaes(lua, car.models);
  step('reading its models');
  const own = await readParts(lua, car.jbeamFiles);
  const common = await readParts(lua, list<string>(await lua('fs:list', { dir: COMMON, pattern: '*.jbeam', depth: -1 })));
  step('reading parts');
  const gear = await cutDrivenGear(lua, car, daes, own, common).catch((err: unknown) => {
    console.warn(`${car.model}: its suspension and engine could not be cut out:`, err);
    return null;
  });
  const files = await ownFiles(lua, car.dir);
  const { carried, seats } = await carriedBy(lua, car, gear, (n) => own.parts.get(n) ?? common.parts.get(n));
  // Its needles, pedals and steering wheel too: moved by its props, no flexbodies.
  const meshes = [...new Set([...car.flexbodies.filter((f) => !gear?.parts.has(f.part ?? '') && !isOccupant(car.paths[f.part ?? ''])).map((f) => f.mesh), ...carried.flatMap((c) => movedMeshes(c.sections.props))])];
  const copies = meshCopies(car);
  // Those of shared parts (licence plates, race seats) are beside those parts, or with what every car may use.
  const locate = (mesh: string) => daes.find((d) => d.nodes.has(copies.get(mesh)?.of ?? mesh));
  const owners = car.flexbodies.filter((f) => !locate(f.mesh)).map((f) => f.part ?? '');
  const lost = await openModels(lua, daes, common, owners, () => meshes.filter((m) => !locate(m)).map((m) => copies.get(m)?.of ?? m));
  if (lost.length) console.warn(`${car.model}: no model found for ${lost.join(', ')}`);
  const dae = subsetDae(meshSources(meshes, locate), '0.62 0.63 0.66', undefined, copies);
  if (!dae) return { gear, model: null, carried, seats, files };
  const model = `/settings/jbeamForge/cars/${safe(car.model)}_${stamp}/${safe(car.model)}.dae`;
  await lua('fs:writeMany', { files: [{ path: model, text: dae }] });
  return { gear, model, carried, seats, files };
}

/** Meshes the game puts somewhere, or draws more than once: each a mesh of its own here, in its place. */
export function meshCopies(car: Pick<GameVehicle, 'flexbodies'>): Map<string, MeshCopy> {
  return new Map(car.flexbodies.filter((f) => f.of || f.pos || f.rot || f.scale).map((f) => [f.mesh, { of: f.of || f.mesh, ...(f.pos ? { pos: f.pos } : {}), ...(f.rot ? { rot: f.rot } : {}), ...(f.scale ? { scale: f.scale } : {}) }]));
}

/** What a car has of its own besides parts and models: Lua its controllers are in, input actions its switches run, the keys for them. */
export async function ownFiles(lua: Lua, dir: string): Promise<CarFile[]> {
  const root = dir.replace(/\/?$/, '/');
  const found = await Promise.all(([[`${root}lua`, '*.lua', -1], [root, 'input_actions*.json', 0], [`${root}inputmaps`, '*.json', -1]] as const).map(([at, pattern, depth]) => lua('fs:list', { dir: at, pattern, depth }).then((l) => list<string>(l)).catch(() => [])));
  const out: CarFile[] = [];
  for (const path of found.flat()) {
    const text = await lua<string>('fs:read', { path }).catch(() => null);
    const file = CarFileSchema.safeParse({ path: path.slice(path.toLowerCase().indexOf(root.toLowerCase()) + root.length), text });
    if (file.success && file.data.text.length < 500_000) out.push(file.data);
  }
  return out;
}

/** The sections of the parts in the car that don't come with a set, with the game's own values for their variables. */
async function carriedBy(lua: Lua, car: GameVehicle, gear: DrivenGear | null, find: (part: string) => JbeamObject | undefined): Promise<{ carried: DrivenCar['carried']; seats: Seated[] }> {
  const latches = new Set(car.latches.map((l) => l.name));
  // Slot by slot, not part by part: the same bulb sits in every lamp, each slot telling it where.
  const slots = [{ part: car.main ?? '', path: '/', slot: '' }, ...car.tree.map((r) => ({ part: r.part, path: r.path ?? '', slot: r.slot }))];
  const at = new Map(slots.map((s, i) => [s.path, i]));
  const above = (path: string) => at.get(path.replace(/[^/]+\/$/, '')) ?? 0;
  const leftOut = (p: string) => !p || !!gear?.parts.has(p) || isOccupant(car.paths[p]) || /^seat_occupant/.test(p);
  const found = slots.map(({ part, path, slot }, i) => {
    const body = leftOut(part) ? undefined : find(part);
    const sections = body ? carriedSections(body, latches) : {};
    const parent = i ? above(path) : 0;
    // A seat's place for someone: the parts above may say who drives.
    const seat = i && part && /^seat_occupant/.test(slot) ? { ...slotOptions(find(slots[parent]!.part), slot) } : null;
    if (seat) seat.variables = { $isDriver: '$isDriver', ...(isJbeamObject(seat.variables ?? null) ? (seat.variables as JbeamObject) : {}) };
    return { part, slot, seat, on: slots[parent]!.part, sections, exprs: openValues(seat ? { seat } : sections), scope: { parent: i ? parent + 1 : 0, vars: i ? slotVariables(find(slots[parent]!.part), slot) : {} } };
  });
  const answers = found.some((f) => f.exprs.length) ? list<unknown>(await lua('vehicle:values', { scopes: found.map((f) => ({ ...f.scope, exprs: f.exprs })) }).catch(() => [])) : [];
  const seats: Seated[] = [];
  const carried = found.flatMap((f, i) => {
    if (!f.seat && !Object.keys(f.sections).length) return [];
    const said = list<unknown>(answers[i]);
    const values = new Map(f.exprs.flatMap((e, k) => (k < said.length ? [[e, list<JbeamValue>(said[k])[0] ?? null] as const] : [])));
    if (f.seat) {
      const place = seated(f.on, f.slot, withValues({ seat: f.seat }, values).seat as JbeamObject);
      if (place) seats.push(place);
      return [];
    }
    return [{ part: f.part, sections: withValues(f.sections, values) }];
  });
  return { carried, seats };
}

async function readDaes(lua: Lua, paths: readonly string[]): Promise<DaeDoc[]> {
  const out: DaeDoc[] = [];
  for (const path of paths) {
    try {
      const bytes = await gameFile(path);
      out.push(indexDae(bytes ? new TextDecoder().decode(bytes) : await lua<string>('fs:read', { path })));
    } catch {
      // unreadable: its meshes stay out
    }
  }
  return out;
}

/**
 * Opens the shared models `missing` names are in: those beside the shared parts that draw them (and
 * `users`), the few every car may use, then the files named most like them. Returns what isn't found.
 */
async function openModels(lua: Lua, daes: DaeDoc[], common: Parts, users: readonly string[], missing: () => string[], always = false): Promise<string[]> {
  if (!always && !missing().length) return [];
  const wanted = new Set(missing());
  // A shared model on a part of the car's own (the spare's rim, LED lamps) is beside the shared parts that draw it.
  const drawing = [...common.parts].filter(([, body]) => flexMeshes(body).some((m) => wanted.has(m))).map(([n]) => n);
  const folders = new Set([...[...users, ...drawing].flatMap((p) => (common.from.has(p) ? [dirOf(common.from.get(p)!)] : [])), COMMON]);
  const read = new Set<string>();
  for (const dir of folders) {
    if (!always && !missing().length) break;
    for (const path of list<string>(await lua('fs:list', { dir, pattern: '*.dae', depth: 0 }))) {
      if (read.has(path)) continue;
      read.add(path);
      daes.push(...(await readDaes(lua, [path])));
    }
  }
  if (missing().length) {
    const all = list<string>(await lua('fs:list', { dir: COMMON, pattern: '*.dae', depth: -1 })).filter((p) => !read.has(p));
    for (const path of likelyModels(all, missing())) {
      if (!missing().length) break;
      daes.push(...(await readDaes(lua, [path])));
    }
  }
  return missing();
}

/**
 * Model files whose names share words with the meshes looked for, the likeliest first (reading all
 * the shared models would be 700 MB): `generic_taillight` is in generic_led_offroad_lights.dae.
 */
export function likelyModels(paths: readonly string[], meshes: readonly string[], max = 12): string[] {
  const words = (s: string) => [...new Set(s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2 && w !== 'vehicles' && w !== 'common' && w !== 'dae').map((w) => w.replace(/s$/, '')))];
  // Meshes named alike (every tyre) are looked for once; each kind's likeliest files in turn.
  const kinds = [...new Map(meshes.map((m) => [words(m).join(' '), words(m)])).values()];
  const ranked = kinds.map((wanted) =>
    paths
      .map((path) => {
        const [file, has] = [words(path.slice(path.lastIndexOf('/') + 1)), words(path)];
        // Its own name counts most, then its folder's, then a word inside another ("taillight", "lights"); a name with other things in it less.
        const worth = (x: string) => (file.includes(x) ? 10 : has.includes(x) ? 3 : x.length > 3 && has.some((h) => h.length > 3 && (x.includes(h) || h.includes(x))) ? 1 : 0);
        const n = wanted.reduce((sum, x) => sum + worth(x), 0);
        return { path, n: n && n - 0.5 * file.filter((w) => !wanted.includes(w)).length };
      })
      .filter((p) => p.n > 0)
      .sort((x, y) => y.n - x.n),
  );
  const out = new Set<string>();
  for (let i = 0; out.size < max && ranked.some((r) => i < r.length); i++) for (const r of ranked) if (r[i] && out.size < max) out.add(r[i]!.path);
  return [...out];
}

/** Cut them and write them to the game's set folder. Null when the car has no suspension of its own to cut. */
async function cutDrivenGear(lua: Lua, car: GameVehicle, carDaes: readonly DaeDoc[], own: Parts, common: Parts): Promise<DrivenGear | null> {
  if (!car.tree.length) return null;
  const find = (n: string) => own.parts.get(n) ?? common.parts.get(n);
  const carSlots = declaredSlotTypes(own.parts.values());
  const isSuspension = suspensionRoots([...common.parts.values(), ...own.parts.values()], own.parts.values());
  const roots = gearRoots(car.tree, (part) => {
    const body = find(part);
    if (!body) return null;
    if (isEnginePart(body)) return 'engine';
    if (isGearboxPart(body)) return 'gearbox';
    return carSlots.has(firstSlotType(body)) && isSuspension(body) ? 'suspension' : null;
  });
  if (!roots.some((r) => r.kind === 'suspension')) return null;

  // The parts in the car come first among the choices for each slot, whatever else fits it.
  const fitted = new Set(car.tree.map((r) => r.part).filter(Boolean));
  const first = (m: ReadonlyMap<string, JbeamObject>) => new Map([...[...m].filter(([n]) => fitted.has(n)), ...[...m].filter(([n]) => !fitted.has(n))]);
  const plans = [...planSets(car.model, await infoOf(lua, car), first(own.parts), first(common.parts), new Set(roots.map((r) => r.part)))].filter((p) => p.kind !== 'panel').map((p) => {
    // Its own hubcaps sit in a slot of the game's wheel: they come with the axle.
    const root = roots.find((r) => r.part === p.part);
    if (root?.kind !== 'suspension') return p;
    return withWheelExtras(p, car.tree.filter((r) => r.part && own.parts.has(r.part) && r.path.startsWith(root.path) && !own.parts.has(r.parent)), (n) => own.parts.get(n));
  });

  step('planning');
  // Models: the car's own, then those beside the shared parts it uses (a shared engine's is in its
  // folder), and the few every car may use (the brakes, the Gavril V8: 16 MB). Reading every shared
  // model would be 700 MB.
  const daes = [...carDaes];
  const locate = (mesh: string) => daes.find((d) => d.nodes.has(mesh));
  const parts = [...new Set(plans.flatMap((p) => p.set.parts as string[]))];
  // What's on the car has to be found; the models of other choices come when they're in the same files.
  const on = [...new Set(parts.flatMap((n) => flexMeshes(find(n) ?? {})))];
  if (plans.some((p) => p.meshes.some((m) => !locate(m)))) await openModels(lua, daes, common, parts.filter((n) => !own.parts.has(n)), () => on.filter((m) => !locate(m)), true);

  step('reading shared models');
  const sets: DrivenGear['sets'] = [];
  for (const plan of plans) {
    const root = roots.find((r) => r.part === plan.part);
    if (!root) continue;
    const dae = subsetDae(meshSources(plan.meshes, locate), plan.shade);
    if (!dae) continue;
    const id = `${car.model}/${safe(plan.part)}`;
    const dir = `/${GAME_SETS}/${setFolder(id)}/`;
    const setJson = JSON.stringify({ ...plan.set, id, logo: null }, null, 1);
    await lua('fs:writeMany', { files: [{ path: dir + plan.meshFile, text: dae }, ...Object.entries(plan.files).map(([file, text]) => ({ path: dir + file, text })), { path: `${dir}set.json`, text: setJson }] });
    sets.push({ kind: root.kind, set: setFromFile(setJson, id, (file) => dir + file), choices: drivenChoices(car.tree, root, find, roots) });
  }
  step('writing sets');
  const cut = roots.filter((r) => sets.some((s) => s.set.part === r.part));
  // A gearbox or engine that didn't cut sits inside one that did: it goes with it.
  return sets.some((s) => s.kind === 'suspension') ? { sets, parts: gearParts(car.tree, cut) } : null;
}
