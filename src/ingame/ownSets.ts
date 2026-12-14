import { step } from './steps';
import { declaredSlotTypes, flexMeshes, heldByBody, indexDae, meshSources, planSets, safe, subsetDae, suspensionRoots, type CarInfo, type DaeDoc, type MeshCopy, withWheelExtras } from '@shared/beamng/cutSets';
import { GAME_SETS, setFolder, setFromFile } from '@shared/content/sets';
import { drivenChoices, gearParts, gearRoots, type GearKind } from '@shared/ingame/runningGear';
import type { SuspensionSet } from '@shared/ipc-contract';
import { carriedSections, carSlots, engineGroups, openValues, seated, slotOptions, slotVariables, swappedMeshes, withValues, type Seated } from '@shared/ingame/carried';
import { movedMeshes } from '@shared/systems/meshes';
import type { System } from '@shared/systems/schema';
import { isJbeamObject, parseJbeam, type JbeamObject, type JbeamValue } from '@shared/jbeam/parse';
import { firstSlotType, slotTypesOf } from '@shared/jbeam/slots';
import { isEnginePart, isGearboxPart } from '@shared/powertrain/specs';
import { slotRows, type SetChoices } from '@shared/suspension/options';
import { movedPart, PLACED, type Place } from '@shared/suspension/slotPlaces';
import { gameFile } from './gameFile';
import type { GameVehicle } from './platform';
import { CarFileSchema, GameSkinSlotSchema, type CarFile, type GameSkinSlot } from '@shared/project/schema';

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
  /** The slots they fill. A bulb's on the axle's mud flaps and on the cab: only the first is a set's. */
  paths: Set<string>;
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

/** Its name and maker: as the game's own menus say them, or else as far as its files do (names there are often keys to a translation). */
async function infoOf(lua: Lua, car: GameVehicle): Promise<CarInfo> {
  const known = list<GameCar>(await lua('cars:list').catch(() => [])).find((c) => c.model === car.model);
  if (known) return { name: known.name, brand: known.brand, ...(known.type ? { type: known.type } : {}) };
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
  /** Which points hold fuel, coolant or nitrous (the game forgets once it has loaded the car). */
  engineGroups?: Record<string, string | string[]>;
  /** Who sits where. */
  seats?: Seated[];
  /** Its own Lua, input actions and key maps. */
  files?: CarFile[];
  /** Its liveries and trims, slot by slot. */
  skins?: GameSkinSlot[];
  /** Meshes its parts draw only with something else fitted (the car's list has them too, with their rules). */
  spare?: string[];
}

/** Put a part's meshes that come and go with what else is fitted among the car's, each with its rule. Returns those not drawn as it is. */
export function spareMeshes(car: Pick<GameVehicle, 'tree' | 'flexbodies' | 'main'>, ours: (part: string) => boolean, find: (part: string) => JbeamObject | undefined): string[] {
  const out: string[] = [];
  const drawn = new Map(car.flexbodies.map((f) => [f.mesh, f]));
  for (const part of new Set([car.main ?? '', ...car.tree.map((r) => r.part)])) {
    if (!part || !ours(part)) continue;
    const rows = swappedMeshes(find(part));
    for (const { mesh, disable, more, on } of rows) {
      const f = drawn.get(mesh);
      if (f) {
        if (f.part === part) f.more = { ...(f.more || {}), disable };
        continue;
      }
      // It hangs where the one it stands in for does.
      const twin = rows.filter((r) => r.on === on).map((r) => drawn.get(r.mesh)).find((x) => x?.part === part) ?? car.flexbodies.find((x) => x.part === part);
      const added = { mesh, part, nodes: twin?.nodes, more: { ...more, disable } } as GameVehicle['flexbodies'][number];
      car.flexbodies.push(added);
      drawn.set(mesh, added);
      out.push(mesh);
    }
  }
  return out;
}

/** The game's liveries and trims for each slot of them this car has, and which is on. Shared ones are in every car's menu as it is. */
export function gameSkins(tree: GameVehicle['tree'], own: ReadonlyMap<string, JbeamObject>, parentOf: (part: string) => JbeamObject | undefined, common: ReadonlyMap<string, JbeamObject> = new Map()): GameSkinSlot[] {
  const out = new Map<string, GameSkinSlot>();
  for (const row of tree) {
    const declared = slotRows(parentOf(row.parent) ?? {}).find((r) => r.key === row.slot);
    const types = (declared?.types ?? [row.slot]).filter((t) => t === 'paint_design' || t.includes('skin_'));
    const slot = types[0];
    if (!slot || out.has(slot)) continue;
    const text = (v: unknown) => (typeof v === 'string' ? v : '');
    const choices = [...own, ...(row.part && common.has(row.part) ? [[row.part, common.get(row.part)!] as const] : [])].flatMap(([part, body]) => {
      const skin = text(body.skinName) || text(body.globalSkin);
      if (!skin || !slotTypesOf(body).some((t) => types.includes(t))) return [];
      const info = isJbeamObject(body.information ?? null) ? (body.information as JbeamObject) : {};
      const colors = [body.default_color, body.default_color_2, body.default_color_3].map(text);
      return [{ part, name: text(info.name) || part, skin, ...(text(body.skinType) ? { skinType: text(body.skinType) } : {}), ...(colors[0] ? { colors: colors.filter(Boolean) } : {}) }];
    });
    const entry = GameSkinSlotSchema.safeParse({ slot, label: (declared?.description || slot).slice(0, 100), fitted: row.part, choices });
    if (choices.length && entry.success) out.set(slot, entry.data);
  }
  return [...out.values()];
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
  const groups = Object.fromEntries([car.main ?? '', ...car.tree.map((r) => r.part)].flatMap((p) => (p && !gear?.parts.has(p) ? [...engineGroups(own.parts.get(p) ?? common.parts.get(p))] : [])));
  const spare = spareMeshes(car, (p) => !gear?.parts.has(p) && !isOccupant(car.paths[p]), (n) => own.parts.get(n) ?? common.parts.get(n));
  // Its needles, pedals and steering wheel too: moved by its props, no flexbodies.
  const meshes = [...new Set([...car.flexbodies.filter((f) => !gear?.parts.has(f.part ?? '') && !isOccupant(car.paths[f.part ?? ''])).map((f) => f.mesh), ...carried.flatMap((c) => movedMeshes(c.sections.props))])];
  const copies = meshCopies(car);
  // Those of shared parts (licence plates, race seats) are beside those parts, or with what every car may use.
  const locate = (mesh: string) => daes.find((d) => d.nodes.has(copies.get(mesh)?.of ?? mesh));
  const owners = car.flexbodies.filter((f) => !locate(f.mesh)).map((f) => f.part ?? '');
  const lost = await openModels(lua, daes, common, owners, () => meshes.filter((m) => !locate(m)).map((m) => copies.get(m)?.of ?? m));
  if (lost.length) console.warn(`${car.model}: no model found for ${lost.join(', ')}`);
  const dae = subsetDae(meshSources(meshes, locate), '0.62 0.63 0.66', undefined, copies);
  const skins = gameSkins(car.tree, own.parts, (n) => own.parts.get(n) ?? common.parts.get(n), common.parts);
  if (!dae) return { gear, model: null, carried, seats, files, skins, engineGroups: groups, spare };
  const model = `/settings/jbeamForge/cars/${safe(car.model)}_${stamp}/${safe(car.model)}.dae`;
  await lua('fs:writeMany', { files: [{ path: model, text: dae }] });
  return { gear, model, carried, seats, files, skins, engineGroups: groups, spare };
}

/** Meshes the game puts somewhere, or draws more than once: each a mesh of its own here, in its place. */
export function meshCopies(car: Pick<GameVehicle, 'flexbodies'>): Map<string, MeshCopy> {
  return new Map(car.flexbodies.filter((f) => f.of || f.pos || f.rot || f.scale).map((f) => [f.mesh, { of: f.of || f.mesh, ...(f.pos ? { pos: f.pos } : {}), ...(f.rot ? { rot: f.rot } : {}), ...(f.scale ? { scale: f.scale } : {}) }]));
}

/** What a car has of its own besides parts and models: Lua its controllers are in, input actions its switches run, the keys for them. */
export async function ownFiles(lua: Lua, dir: string): Promise<CarFile[]> {
  const root = dir.replace(/\/?$/, '/');
  const found = await Promise.all(([[`${root}lua`, '*.lua', -1], [root, 'input_actions*.json', 0], [`${root}inputmaps`, '*.json', -1], [root, '*.interaction.json', -1]] as const).map(([at, pattern, depth]) => lua('fs:list', { dir: at, pattern, depth }).then((l) => list<string>(l)).catch(() => [])));
  const out: CarFile[] = [];
  for (const path of found.flat()) {
    const text = await lua<string>('fs:read', { path }).catch(() => null);
    const file = CarFileSchema.safeParse({ path: path.slice(path.toLowerCase().indexOf(root.toLowerCase()) + root.length), text });
    if (file.success && file.data.text.length < 500_000) out.push(file.data);
  }
  return out;
}

/**
 * What the car does to each of these parts from above, in the game's own numbers: where the slots it
 * sits in put it (a truck's rear axle goes back with its frame), and the components its set reads
 * but other parts of the car set (how far apart its twin wheels are).
 */
export async function fromAbove(lua: Lua, car: Pick<GameVehicle, 'tree' | 'main'>, wanted: readonly { path: string; parts: readonly JbeamObject[] }[], find: (part: string) => JbeamObject | undefined): Promise<{ place: JbeamObject; components: JbeamObject }[]> {
  const slots = carSlots(car.main ?? undefined, car.tree, find);
  const at = new Map(slots.map((s, i) => [s.path, i]));
  const above = slots.map(({ path }, i) => (i ? (at.get(path.replace(/[^/]+\/$/, '')) ?? 0) : 0));
  const said = slots.map(({ slot, nth }, i) => (i ? Object.entries(slotOptions(find(slots[above[i]!]!.part), slot, nth)).filter(([k]) => /^node(Offset|Move|Rotate)\d{0,2}$/.test(k)) : []));
  const formula = (v: JbeamValue | undefined): v is string => typeof v === 'string' && v.startsWith('$');
  // Every component path the sets name that they don't set themselves.
  const paths = wanted.map(({ parts }) => {
    const own = new Set(parts.flatMap((p) => (isJbeamObject(p.components) ? Object.keys(p.components) : [])));
    return [...new Set([...JSON.stringify(parts).matchAll(/\$components((?:\.[A-Za-z_]\w*)+)/g)].map((m) => m[1]!.slice(1)))].filter((p) => !own.has(p.split('.')[0]!));
  });
  const exprs = said.map((list) => [...new Set(list.flatMap(([, v]) => (isJbeamObject(v) ? Object.values(v).filter(formula) : formula(v) ? [v] : [])))]);
  const all = [...new Set(paths.flat())];
  const scopes = [...slots.map(({ slot, nth }, i) => ({ parent: i ? above[i]! + 1 : 0, vars: i ? slotVariables(find(slots[above[i]!]!.part), slot, nth) : {}, exprs: exprs[i]! })), { parent: 0, vars: {}, exprs: all.map((p) => `$=$components.${p}`) }];
  const answers = list<unknown>(await lua('vehicle:values', { scopes }));
  const got = (i: number, k: number) => list<JbeamValue>(list<unknown>(answers[i])[k])[0];
  const components = new Map(all.map((p, k) => [p, got(slots.length, k)]));
  return wanted.map(({ path }, w) => {
    const line: number[] = [];
    for (let i = at.get(path) ?? 0; i > 0 && line.length < 60; i = above[i]!) line.unshift(i);
    const place: JbeamObject = {};
    // Down the tree: a slot that says its own puts it in the place of the one above.
    for (const i of line)
      for (const [k, v] of said[i]!) {
        const value = (x: JbeamValue | undefined) => (formula(x) ? got(i, exprs[i]!.indexOf(x)) : x);
        const xyz = value(v);
        if (isJbeamObject(xyz ?? null)) place[k] = Object.fromEntries(Object.entries(xyz as JbeamObject).flatMap(([a, x]) => (typeof value(x) === 'number' ? [[a, value(x)!]] : [])));
        else delete place[k];
      }
    const tree: JbeamObject = {};
    for (const p of paths[w]!) {
      const v = components.get(p);
      if (typeof v !== 'number' && typeof v !== 'boolean' && typeof v !== 'string') continue;
      const keys = p.split('.');
      let o = tree;
      for (const k of keys.slice(0, -1)) o = (isJbeamObject(o[k] ?? null) ? o[k] : (o[k] = {})) as JbeamObject;
      o[keys.at(-1)!] = v;
    }
    return { place, components: tree };
  });
}

/** The sections of the parts in the car that don't come with a set, with the game's own values for their variables. */
async function carriedBy(lua: Lua, car: GameVehicle, gear: DrivenGear | null, find: (part: string) => JbeamObject | undefined): Promise<{ carried: DrivenCar['carried']; seats: Seated[] }> {
  // Slot by slot, not part by part: the same bulb sits in every lamp, each slot telling it where.
  const slots = carSlots(car.main ?? undefined, car.tree, find);
  const at = new Map(slots.map((s, i) => [s.path, i]));
  const above = (path: string) => at.get(path.replace(/[^/]+\/$/, '')) ?? 0;
  const leftOut = (p: string, path: string) => !p || !!gear?.parts.has(p) || !!gear?.paths.has(path) || isOccupant(car.paths[p]) || /^seat_occupant/.test(p);
  const found = slots.map(({ part, path, slot, nth }, i) => {
    const body = leftOut(part, path) ? undefined : find(part);
    const sections = body ? carriedSections(body) : {};
    const parent = i ? above(path) : 0;
    // A seat's place for someone: the parts above may say who drives.
    const seat = i && part && /^seat_occupant/.test(slot) ? { ...slotOptions(find(slots[parent]!.part), slot, nth) } : null;
    if (seat) seat.variables = { $isDriver: '$isDriver', $seatID: '$seatID', ...(isJbeamObject(seat.variables ?? null) ? (seat.variables as JbeamObject) : {}) };
    return { part, slot, seat, on: slots[parent]!.part, sections, exprs: openValues(seat ? { seat } : sections), scope: { parent: i ? parent + 1 : 0, vars: i ? slotVariables(find(slots[parent]!.part), slot, nth) : {} } };
  });
  const answers = found.some((f) => f.exprs.length) ? list<unknown>(await lua('vehicle:values', { scopes: found.map((f) => ({ ...f.scope, exprs: f.exprs })) }).catch(() => [])) : [];
  // Where the slots above put each part: its lamps and cameras are there.
  const places = await fromAbove(lua, car, slots.map((s) => ({ path: s.path, parts: [] })), find).catch(() => []);
  const seats: Seated[] = [];
  const carried = found.flatMap((f, i) => {
    if (!f.seat && !Object.keys(f.sections).length) return [];
    const said = list<unknown>(answers[i]);
    const values = new Map(f.exprs.flatMap((e, k) => (k < said.length ? [[e, list<JbeamValue>(said[k])[0] ?? null] as const] : [])));
    if (f.seat) {
      // What the slots above the seat do to it as well (the US semi's seats are raised 66 mm).
      const place = seated(f.on, f.slot, { ...(withValues({ seat: f.seat }, values).seat as JbeamObject), ...places[i]?.place });
      if (place) seats.push(place);
      return [];
    }
    const sections = withValues(f.sections, values);
    const place = (places[i]?.place ?? {}) as Place;
    return [{ part: f.part, sections: Object.keys(place).length ? (movedPart(sections, place, (v) => (typeof v === 'number' ? v : 0))) : sections }];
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

/** Meshes searched for in every shared model and not there. */
const nowhere = new Set<string>();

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
      read.add(path);
      daes.push(...(await readDaes(lua, [path])));
    }
    // Named like none of its file's words (the ETK 800's bonnet latch is in generic_racing_interior.dae): each is searched, once a session for a name no file has.
    const left = () => missing().filter((m) => !nowhere.has(m) && !m.startsWith('$'));
    for (const path of left().length ? all.filter((p) => !read.has(p)) : []) {
      const names = left();
      if (!names.length) break;
      if (list<string>(await lua('fs:naming', { path, names }).catch(() => [])).length) daes.push(...(await readDaes(lua, [path])));
    }
    for (const m of left()) nowhere.add(m);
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

/** The slots the cut sets fill: all under theirs, but for parts no set has and what sits in those. */
export function slotsInSets(tree: readonly { part: string; path: string }[], cut: readonly { path: string }[], has: (part: string) => boolean): Set<string> {
  const under = tree.filter((r) => cut.some((c) => r.path.startsWith(c.path)));
  const left = under.filter((r) => r.part && !has(r.part));
  return new Set(under.filter((r) => !left.some((l) => r.path.startsWith(l.path))).map((r) => r.path));
}

/** `parts` without those no set has, nor what sits in them. */
export function withoutLeftOver(tree: readonly { part: string; path: string }[], parts: ReadonlySet<string>, has: (part: string) => boolean): Set<string> {
  const left = tree.filter((r) => parts.has(r.part) && !has(r.part));
  const out = new Set(left.flatMap((l) => tree.filter((r) => r.path.startsWith(l.path)).map((r) => r.part)));
  return new Set([...parts].filter((p) => !out.has(p)));
}

/**
 * A part that doesn't say how much drag its first triangles have takes it from the part the game read before it: none, on a
 * Sunburst's front hubs. Cut out on its own they'd have the game's usual 100 and slow the car, so it's written down as it was.
 */
export function sayDrag(parts: Record<string, JbeamObject>, tris: GameVehicle['tris']): void {
  for (const [name, body] of Object.entries(parts)) {
    const table = body.triangles;
    if (!Array.isArray(table)) continue;
    const at = table.findIndex((row, i) => i > 0 && (Array.isArray(row) || (isJbeamObject(row) && row.dragCoef !== undefined)));
    const first = table[at];
    if (!Array.isArray(first) || first.some((c) => isJbeamObject(c) && c.dragCoef !== undefined)) continue;
    const ids = first.slice(0, 3).map(String).sort().join(' ');
    const live = tris.find(([a, b, c, part]) => part === name && [a, b, c].sort().join(' ') === ids);
    // 100 is what the game takes when nothing has said.
    if (live) table.splice(1, 0, { dragCoef: live[4] && typeof live[4].dragCoef === 'number' ? live[4].dragCoef : 100 });
  }
}

/** Takes these points out of the parts' own node tables; returns the ones that were there. */
export function withoutPoints(parts: Record<string, JbeamObject>, points: ReadonlySet<string>): string[] {
  const out = new Set<string>();
  for (const [name, body] of Object.entries(parts)) {
    const table = body.nodes;
    if (!Array.isArray(table)) continue;
    const id = Array.isArray(table[0]) ? table[0].indexOf('id') : -1;
    const kept = table.filter((r, i) => {
      const point = i > 0 && id >= 0 && Array.isArray(r) ? r[id] : undefined;
      if (typeof point !== 'string' || !points.has(point)) return true;
      out.add(point);
      return false;
    });
    if (kept.length < table.length) parts[name] = { ...body, nodes: kept };
  }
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
  const plans = [...planSets(car.model, await infoOf(lua, car), first(own.parts), first(common.parts), new Set(roots.map((r) => r.part)), fitted)].filter((p) => p.kind !== 'panel').map((p) => {
    // Its own hubcaps sit in a slot of the game's wheel: they come with the axle.
    const root = roots.find((r) => r.part === p.part);
    if (root?.kind !== 'suspension') return p;
    return withWheelExtras(p, car.tree.filter((r) => r.part && own.parts.has(r.part) && r.path.startsWith(root.path) && !own.parts.has(r.parent)), (n) => own.parts.get(n));
  });

  // Where this car has them, and where this car's own points are.
  const bodies = plans.map((p) => ({ parts: JSON.parse(p.files['jbeam.json']) as Record<string, JbeamObject>, options: p.files['options.json'] ? (JSON.parse(p.files['options.json']) as { parts: Record<string, JbeamObject>; anchors?: Record<string, unknown> }) : null }));
  const placed = await fromAbove(lua, car, plans.map((p, i) => ({ path: roots.find((r) => r.part === p.part)?.path ?? '/', parts: [...Object.values(bodies[i]!.parts), ...Object.values(bodies[i]!.options?.parts ?? {})] })), find).catch((err: unknown) => {
    console.warn(`${car.model}: where its slots put its suspension could not be asked:`, err);
    return [];
  });
  const livePos = new Map(car.nodes.flatMap((n) => (n.pos ? [[n.id, n.pos] as const] : [])));
  const real = (anchors: Record<string, unknown>) => Object.fromEntries(Object.entries(anchors).map(([id, pos]) => [id, livePos.get(id) ?? pos]));
  // A suspension can list points of the body another part says last (the midsize's weight reduction): those are the body's.
  const inSets = new Set(bodies.flatMap((b) => [...Object.keys(b.parts), ...Object.keys(b.options?.parts ?? {})]));
  const bodys = new Set(car.nodes.flatMap((n) => (n.pos && n.part && !inSets.has(n.part) ? [n.id] : [])));
  plans.forEach((p, i) => {
    const { parts: set, options } = bodies[i]!;
    const lost = [...withoutPoints(set, bodys), ...(options?.parts ? withoutPoints(options.parts, bodys) : [])];
    sayDrag(set, car.tris);
    const root = set[p.part];
    const from = placed[i];
    if (root && from) {
      if (Object.keys(from.place).length) root[PLACED] = from.place;
      if (Object.keys(from.components).length) root.components = { ...from.components, ...(isJbeamObject(root.components ?? null) ? (root.components as JbeamObject) : {}) };
    }
    p.files['jbeam.json'] = JSON.stringify(set, null, 1);
    p.files['anchors.json'] = JSON.stringify(real({ ...(JSON.parse(p.files['anchors.json']) as Record<string, unknown>), ...Object.fromEntries(lost.map((id) => [id, livePos.get(id)])) }));
    if (options) p.files['options.json'] = JSON.stringify({ ...options, anchors: real(options.anchors ?? {}) });
  });

  step('planning');
  // Models: the car's own, then those beside the shared parts it uses (a shared engine's is in its
  // folder), and the few every car may use (the brakes, the Gavril V8: 16 MB). Reading every shared
  // model would be 700 MB.
  const daes = [...carDaes];
  const locate = (mesh: string) => daes.find((d) => d.nodes.has(mesh));
  const parts = [...new Set(plans.flatMap((p) => p.set.parts as string[]))];
  // What's on the car has to be found; the models of other choices come when they're in the same files.
  const cutting = new Set(plans.flatMap((p) => p.meshes));
  const on = [...new Set([...parts, ...fitted].flatMap((n) => flexMeshes(find(n) ?? {})))].filter((m) => cutting.has(m));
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
    sets.push({ kind: root.kind, set: setFromFile(setJson, id, (file) => dir + file), choices: drivenChoices(car.tree, root, find, roots, (n) => { const b = bodies[plans.indexOf(plan)]!; return n in b.parts || !(n in (b.options?.parts ?? {})); }) });
  }
  step('writing sets');
  const cut = roots.filter((r) => sets.some((s) => s.set.part === r.part));
  // A gearbox or engine that didn't cut sits inside one that did: it goes with it.
  if (!sets.some((s) => s.kind === 'suspension')) return null;
  // What no set brings stays with the car: the US semi's mud flaps sit in a slot of its rear suspension.
  const brought = new Set(bodies.flatMap((b) => [...Object.keys(b.parts), ...Object.keys(b.options?.parts ?? {})]));
  const has = (n: string) => brought.has(n) || !own.parts.has(n) || roots.some((r) => r.part === n);
  return { sets, parts: withoutLeftOver(car.tree, gearParts(car.tree, cut), has), paths: slotsInSets(car.tree, cut, has) };
}

/** The points of a set its car's body held, found again from the car for a set cut by an older version; null where the car can't be read. */
export async function heldAgain(lua: Lua, set: Pick<SuspensionSet, 'vehicle'>, parts: Record<string, JbeamObject>): Promise<string[] | null> {
  if (!/^[\w.-]+$/.test(set.vehicle)) return null;
  const own = await readParts(lua, list<string>(await lua('fs:list', { dir: `/vehicles/${set.vehicle}/`, pattern: '*.jbeam', depth: -1 })));
  return own.parts.size ? heldByBody(parts, own.parts) : null;
}

/** A car of the game (or of a mod) the pickers can take parts from. */
export interface GameCar {
  model: string;
  dir: string;
  name: string;
  brand: string;
  type: string;
}

/** The shared parts, read once for as many cars as are asked for in a row. */
export const readShared = async (lua: Lua): Promise<Parts> => readParts(lua, list<string>(await lua('fs:list', { dir: COMMON, pattern: '*.jbeam', depth: -1 })));

/**
 * Every suspension, engine and gearbox of a car that isn't being driven, put with the sets the
 * pickers offer. Those already there stay as they are. Says how many were added.
 */
export async function cutCarSets(lua: Lua, car: GameCar, shared: Parts): Promise<number> {
  const own = await readParts(lua, list<string>(await lua('fs:list', { dir: car.dir, pattern: '*.jbeam', depth: -1 })));
  const there = new Set(list<string>(await lua('fs:list', { dir: `/${GAME_SETS}/${setFolder(car.model)}/`, pattern: 'set.json', depth: -1 })).map((p) => dirOf(p).replace(/^\/?/, '/')));
  const dirFor = (part: string) => `/${GAME_SETS}/${setFolder(`${car.model}/${safe(part)}`)}/`;
  const plans = [...planSets(car.model, { name: car.name, brand: car.brand, ...(car.type ? { type: car.type } : {}) }, own.parts, shared.parts)].filter((p) => p.kind !== 'panel' && !there.has(dirFor(p.part)));
  if (!plans.length) return 0;
  const daes = await readDaes(lua, list<string>(await lua('fs:list', { dir: car.dir, pattern: '*.dae', depth: -1 })));
  const locate = (mesh: string) => daes.find((d) => d.nodes.has(mesh));
  const needed = [...new Set(plans.flatMap((p) => p.meshes))];
  const parts = [...new Set(plans.flatMap((p) => p.set.parts as string[]))];
  // What the sets come with has to be found; other choices' models come when they're in the same files.
  const on = [...new Set(parts.flatMap((n) => flexMeshes(own.parts.get(n) ?? shared.parts.get(n) ?? {})))].filter((m) => needed.includes(m));
  if (needed.some((m) => !locate(m))) await openModels(lua, daes, shared, parts.filter((n) => !own.parts.has(n)), () => on.filter((m) => !locate(m)), true);
  let n = 0;
  for (const plan of plans) {
    const dae = subsetDae(meshSources(plan.meshes, locate), plan.shade);
    if (!dae) continue;
    const dir = dirFor(plan.part);
    const setJson = JSON.stringify({ ...plan.set, id: `${car.model}/${safe(plan.part)}`, logo: null }, null, 1);
    await lua('fs:writeMany', { files: [{ path: dir + plan.meshFile, text: dae }, ...Object.entries(plan.files).map(([file, text]) => ({ path: dir + file, text })), { path: `${dir}set.json`, text: setJson }] });
    n++;
  }
  return n;
}
