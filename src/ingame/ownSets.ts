import { categoryOf, declaredSlotTypes, indexDae, meshSources, planSets, safe, SET_CATEGORIES, subsetDae, type CarInfo, type DaeDoc } from '@shared/beamng/cutSets';
import { GAME_SETS, setFolder, setFromFile } from '@shared/content/sets';
import { drivenChoices, gearParts, gearRoots, type GearKind } from '@shared/ingame/runningGear';
import type { SuspensionSet } from '@shared/ipc-contract';
import { isJbeamObject, parseJbeam, type JbeamObject } from '@shared/jbeam/parse';
import { firstSlotType } from '@shared/jbeam/slots';
import { isEnginePart, isGearboxPart } from '@shared/powertrain/specs';
import type { SetChoices } from '@shared/suspension/options';
import { gameFile } from './gameFile';
import type { GameVehicle } from './platform';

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

async function readParts(lua: Lua, files: readonly string[]): Promise<{ parts: Map<string, JbeamObject>; from: Map<string, string> }> {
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
}

/**
 * A car's model file holds every variant there is (the Covet's: 449 meshes, a trailer and a pickup
 * bed among them). Opened whole it had the panel drawing all of them, and the mod shipping them.
 */
export async function cutDrivenCar(lua: Lua, car: GameVehicle, stamp = Date.now().toString(36)): Promise<DrivenCar> {
  const daes = await readDaes(lua, car.models);
  const gear = await cutDrivenGear(lua, car, daes).catch((err: unknown) => {
    console.warn(`${car.model}: its suspension and engine could not be cut out:`, err);
    return null;
  });
  const meshes = [...new Set(car.flexbodies.filter((f) => !gear?.parts.has(f.part ?? '')).map((f) => f.mesh))];
  const dae = subsetDae(meshSources(meshes, (mesh) => daes.find((d) => d.nodes.has(mesh))), '0.62 0.63 0.66');
  if (!dae) return { gear, model: null };
  const model = `/settings/jbeamForge/cars/${safe(car.model)}_${stamp}/${safe(car.model)}.dae`;
  await lua('fs:writeMany', { files: [{ path: model, text: dae }] });
  return { gear, model };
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

/** Cut them and write them to the game's set folder. Null when the car has no suspension of its own to cut. */
async function cutDrivenGear(lua: Lua, car: GameVehicle, carDaes: readonly DaeDoc[]): Promise<DrivenGear | null> {
  if (!car.tree.length) return null;
  const own = await readParts(lua, car.jbeamFiles);
  const common = await readParts(lua, list<string>(await lua('fs:list', { dir: COMMON, pattern: '*.jbeam', depth: -1 })));
  const find = (n: string) => own.parts.get(n) ?? common.parts.get(n);
  const carSlots = declaredSlotTypes(own.parts.values());
  const roots = gearRoots(car.tree, (part) => {
    const body = find(part);
    if (!body) return null;
    if (isEnginePart(body)) return 'engine';
    if (isGearboxPart(body)) return 'gearbox';
    const slotType = firstSlotType(body);
    return carSlots.has(slotType) && SET_CATEGORIES.has(categoryOf(slotType) ?? '') && /suspension|axle/i.test(slotType) ? 'suspension' : null;
  });
  if (!roots.some((r) => r.kind === 'suspension')) return null;

  // The parts in the car come first among the choices for each slot, whatever else fits it.
  const fitted = new Set(car.tree.map((r) => r.part).filter(Boolean));
  const first = (m: ReadonlyMap<string, JbeamObject>) => new Map([...[...m].filter(([n]) => fitted.has(n)), ...[...m].filter(([n]) => !fitted.has(n))]);
  const plans = [...planSets(car.model, await infoOf(lua, car), first(own.parts), first(common.parts), new Set(roots.map((r) => r.part)))].filter((p) => p.kind !== 'panel');

  // Models: the car's own, then those beside the shared parts it uses (a shared engine's is in its
  // folder), and the few every car may use (the brakes, the Gavril V8: 16 MB). Reading every shared
  // model would be 700 MB.
  const daes = [...carDaes];
  const locate = (mesh: string) => daes.find((d) => d.nodes.has(mesh));
  const folders = new Set([COMMON, ...plans.flatMap((p) => (p.set.parts as string[]).filter((n) => !own.parts.has(n))).flatMap((n) => (common.from.has(n) ? [dirOf(common.from.get(n)!)] : []))]);
  if (plans.some((p) => p.meshes.some((m) => !locate(m))))
    for (const dir of folders) for (const path of list<string>(await lua('fs:list', { dir, pattern: '*.dae', depth: 0 }))) daes.push(...(await readDaes(lua, [path])));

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
  const cut = roots.filter((r) => sets.some((s) => s.set.part === r.part));
  // A gearbox or engine that didn't cut sits inside one that did: it goes with it.
  return sets.some((s) => s.kind === 'suspension') ? { sets, parts: gearParts(car.tree, cut) } : null;
}
