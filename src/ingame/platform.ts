import type { OptionValue } from '@shared/project/schema';
import type { EventChannel, ExportBundle, ForgeApi, InvokeChannel, IpcResult, LibraryItem, RecentProject, SuspensionSet } from '@shared/ipc-contract';
import { vehicleLogReport } from '@shared/beamng/logReport';
import type { LibraryScript } from '@shared/lua/types';
import { definitionsOf } from '@shared/materials/gameDefs';
import type { MaterialDef } from '@shared/materials/schema';
import type { TaxonomyEntry } from '@shared/taxonomy/schema';
import { GAME_SETS, setFromFile } from '@shared/content/sets';
import { measuredFigures } from '@shared/export/performance';
import type { Tune, TuneFound } from '@shared/ingame/tune';
import type { LivePaint } from '@shared/ingame/paints';
import type { GameLatch } from '@shared/ingame/latches';
import type { ContentKind } from '@shared/content/manifest';
import { GAME_LIBRARY, ITEM_FILE, mapPaths, readPackMaterial, readPackObject } from '@shared/content/library';
import { parseLibraryScript } from '@shared/lua/library/share';
import type { GameSlot } from '@shared/ingame/runningGear';
import { gameFile } from './gameFile';
import { cutCarSets, cutDrivenCar, heldAgain, readShared, type DrivenCar, type GameCar } from './ownSets';
import { checksMessage, type CheckResult } from '@shared/ingame/checks';
import { LAYOUT_VERSION, StoredLayoutSchema } from '@shared/layout-schema';
import { DEFAULT_SETTINGS, mergeSettings, SettingsPatchSchema, type Settings } from '@shared/settings-schema';
import { HELD_RULE } from '@shared/beamng/cutSets';
import type { JbeamObject } from '@shared/jbeam/parse';
import { AUDIO, BLEND, blendSamples, hornsOf, sortHorns } from '@shared/sound/gameSounds';

/**
 * JBeam Forge inside BeamNG.drive: the same `window.forge` the desktop app gets from Electron,
 * answered by the game instead. Settings, layouts and projects live in the user folder
 * (settings/jbeamForge/), files are read through the game's own file system (so a game car's
 * files are reachable), and mods are written to mods/unpacked/. Everything goes through
 * jbeamForge.lua; what has no in-game version yet says so.
 */

/** What the game side answers with (jbeamForge.lua → M.call). */
export interface LuaReply {
  ok: boolean;
  value?: unknown;
  error?: { message: string };
}

/** How the screen talks to the game: given by the Vue component that mounts JBeam Forge. */
export interface GameBridge {
  /** Folder the mod's UI files are served from (…/mods/jbeamForge/). */
  base: string;
  call: (channel: string, req: unknown) => Promise<LuaReply>;
  on: (name: string, listener: (payload: unknown) => void) => () => void;
}

/** The car being driven, as the game built it (jbeamForge.lua → currentVehicle). */
export type Maybe<T> = T | false | null | undefined;
export type GameBeam = [string, string, Maybe<number>?, Maybe<number>?, Maybe<number | 'FLT_MAX'>?, Maybe<number | 'FLT_MAX'>?, Maybe<string>?, Maybe<number>?, Maybe<number>?, Maybe<number>?, Maybe<number>?, Maybe<number>?, Maybe<number>?, Maybe<string>?, Maybe<Record<string, OptionValue>>?];

export interface GameVehicle {
  id: number;
  model: string;
  dir: string;
  /** Its main part (not in the tree: that's what fills its slots). */
  main?: string;
  /** It comes with the game (not a mod's car). */
  official?: boolean;
  config: { file?: string; parts?: Record<string, string>; vars?: Record<string, number>; paints?: unknown };
  /** Its factory paints by name, and the three it wears. */
  paints?: Record<string, LivePaint> | [];
  worn?: LivePaint[];
  jbeamFiles: string[];
  models: string[];
  nodes: { id: string; pos: [number, number, number] | null; weight?: number; part?: string; collision?: boolean; selfCollision?: boolean; loose?: boolean; /** Its first group, which decides what it can touch. */ group?: Maybe<string>; named?: Maybe<boolean>; more?: Maybe<Record<string, OptionValue>> }[];
  /** [node1, node2, spring, damp, strength, deform, part, type, precompression, long bound, short bound, limit spring, limit damp, break group, its other settings]; false where the game has no value. */
  beams: GameBeam[];
  /** [node1, node2, node3, part] */
  torsionbars: { ids: string[]; part?: Maybe<string>; spring: number; damp: number; deform?: Maybe<number | 'FLT_MAX'>; strength?: Maybe<number | 'FLT_MAX'>; angle?: Maybe<number>; more?: Maybe<Record<string, OptionValue>> }[];
  triggers: { name: string; part?: Maybe<string>; action: string; /** Its other clicks. */ also?: Maybe<Record<string, string>>; pos: [number, number, number]; size: [number, number, number] }[];
  rails: { name: string; part?: Maybe<string>; links: string[]; looped: boolean; capped: boolean; slides: { id: string; part?: Maybe<string>; spring: Maybe<number>; strength?: Maybe<number | 'FLT_MAX'>; tolerance: number; fixed: boolean }[] }[];
  tris: [string, string, string, Maybe<string>?, Maybe<Record<string, OptionValue>>?][];
  latches: GameLatch[];
  /** Part → the slots it sits in, then itself: "/body/door_FL/mirror_L/mirror_L". */
  paths: Record<string, string>;
  /** `more`: what it does when what holds it bends or breaks (glass cracks). */
  flexbodies: { mesh: string; /** Its name in the models, when it's drawn more than once. */ of?: Maybe<string>; /** Where its row puts it: metres, degrees, times. */ pos?: Maybe<[number, number, number]>; rot?: Maybe<[number, number, number]>; scale?: Maybe<[number, number, number]>; nodes?: string[]; part?: string; more?: Maybe<Record<string, OptionValue>> }[];
  /** Every slot of the car and the part in it. */
  tree: GameSlot[];
  /** Times every panel's and wheel's drag (the game's scaledragCoef). */
  dragScale?: Maybe<number>;
  refNodes?: Record<'ref' | 'back' | 'left' | 'up' | 'leftCorner' | 'rightCorner', string | undefined>;
}

/** A list from Lua: an empty Lua table comes over as {} rather than []. */
const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** One row from Lua: with a gap in it, it comes over as { "1": …, "2": …, "7": … }. */
const row = (v: unknown): unknown[] => {
  if (Array.isArray(v)) return v as unknown[];
  if (!v || typeof v !== 'object') return [];
  const out: unknown[] = [];
  for (const [k, x] of Object.entries(v)) if (/^[1-9]\d?$/.test(k)) out[Number(k) - 1] = x;
  return Array.from(out);
};

/** The car as Lua sends it, with every list a list. */
export function gameVehicle(raw: GameVehicle | null): GameVehicle | null {
  if (!raw || typeof raw !== 'object') return null;
  return {
    ...raw,
    jbeamFiles: list(raw.jbeamFiles),
    models: list(raw.models),
    nodes: list<GameVehicle['nodes'][number]>(raw.nodes).map((n) => ({ ...n, pos: Array.isArray(n.pos) && n.pos.length === 3 ? n.pos : null })),
    beams: list(raw.beams).map(row).filter((b): b is GameBeam => typeof b[0] === 'string' && typeof b[1] === 'string'),
    torsionbars: list<GameVehicle['torsionbars'][number]>(raw.torsionbars).filter((t) => Array.isArray(t.ids) && t.ids.length === 4),
    triggers: list<GameVehicle['triggers'][number]>(raw.triggers).filter((t) => typeof t.name === 'string' && typeof t.action === 'string' && Array.isArray(t.pos) && t.pos.length === 3 && Array.isArray(t.size) && t.size.length === 3),
    rails: list<GameVehicle['rails'][number]>(raw.rails).filter((r) => typeof r.name === 'string' && Array.isArray(r.links) && Array.isArray(r.slides)),
    tris: list<GameVehicle['tris'][number]>(raw.tris).filter((t) => Array.isArray(t) && t.length >= 3),
    latches: list<GameLatch>(raw.latches),
    tree: list<GameSlot>(raw.tree).filter((r) => typeof r.slot === 'string' && typeof r.path === 'string'),
    paths: raw.paths && typeof raw.paths === 'object' && !Array.isArray(raw.paths) ? raw.paths : {},
    flexbodies: list<GameVehicle['flexbodies'][number]>(raw.flexbodies).map((f) => ({ ...f, nodes: list<string>(f.nodes) })),
  };
}

export interface GameLibraryItem {
  path: string;
  name: string;
  category: string;
}

const PROJECTS = '/settings/jbeamForge/projects/';
const NOT_HERE = 'ENOSYS';
const MY_SCRIPTS = `/${GAME_LIBRARY}/scripts/mine/`;

type Handler = (req: never) => unknown;

/** Where the game's camera goes to be the viewport's, in the car's own space, and which of the car's meshes fade. */
export interface WorldLook {
  eye: readonly number[];
  forward: readonly number[];
  up: readonly number[];
  fov: number;
  /** The whole car's opacity, then meshes hidden and meshes kept solid. `faded` changes whenever those do. */
  faded?: string;
  alpha?: number;
  hide?: string[];
  show?: string[];
}

export function createGameForge(bridge: GameBridge): ForgeApi & { ingame: true; game: { vehicle: () => Promise<GameVehicle | null>; cutCar: (car: GameVehicle) => Promise<DrivenCar>; spawn: (model: string, config?: string, stay?: boolean) => Promise<void>; close: () => Promise<void>; draw: (structure: { nodes: [number, number, number][]; beams: [number, number][] } | null) => Promise<void>; look: (look: WorldLook | null) => Promise<void>; car: () => Promise<{ id: number; model: string; config: string } | null> } } {
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  const emit = (channel: EventChannel, payload: unknown) => listeners.get(channel)?.forEach((l) => l(payload));

  const lua = async <T>(channel: string, req: unknown = null): Promise<T> => {
    const r = await bridge.call(channel, req);
    if (!r.ok) throw new Error(r.error?.message ?? `${channel} failed`);
    return r.value as T;
  };
  const store = {
    read: async <T>(key: string): Promise<T | null> => {
      const text = await lua<string | null>('store:read', { key });
      if (!text) return null;
      try {
        return JSON.parse(text) as T;
      } catch {
        return null;
      }
    },
    write: (key: string, value: unknown) => lua('store:write', { key, text: JSON.stringify(value, null, 1) }),
  };

  let settings: Settings | null = null;
  const loadSettings = async (): Promise<Settings> => {
    if (!settings) settings = mergeSettings((await store.read('settings.json')) ?? DEFAULT_SETTINGS);
    return settings;
  };

  const recent = {
    list: async () => (await store.read<RecentProject[]>('recent.json')) ?? [],
    touch: async (path: string, text: string, thumbnail?: string | null) => {
      let meta: { name: string; slug: string } = { name: 'Untitled', slug: 'untitled' };
      try {
        const doc = JSON.parse(text) as { meta?: { name?: string; slug?: string } };
        meta = { name: doc.meta?.name ?? meta.name, slug: doc.meta?.slug ?? meta.slug };
      } catch {
        // not JSON: keep the defaults
      }
      const list = (await recent.list()).filter((r) => r.path !== path);
      list.unshift({ path, ...meta, openedAt: new Date().toISOString(), exists: true, thumbnail: thumbnail ?? null });
      await store.write('recent.json', list.slice(0, 12));
    },
  };

  const bytesOf = (base64: string): Uint8Array => {
    const bin = atob(base64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  };
  const dirOf = (p: string) => p.slice(0, p.lastIndexOf('/') + 1);
  const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'mod';

  /** The packs the desktop app put in the game's user folder. One that doesn't read is left out. */
  const readLibrary = async <T>(kind: ContentKind, read: (text: string, folder: string, rel: string) => T): Promise<{ path: string; item: T }[]> => {
    const root = `/${GAME_LIBRARY}/${kind}/`;
    const found = list<string>(await lua<string[]>('fs:list', { dir: root, pattern: '*', depth: -1 }))
      .map((p) => (p.startsWith('/') ? p : `/${p}`))
      .filter(ITEM_FILE[kind])
      .sort();
    const out: { path: string; item: T }[] = [];
    for (let i = 0; i < found.length; i += 100) {
      const some = found.slice(i, i + 100);
      const texts = list<string | false>(await lua('fs:readMany', { paths: some }));
      some.forEach((path, k) => {
        const text = texts[k];
        if (!text) return;
        // A script is one file; a material or a mesh is its folder.
        const own = kind === 'scripts' ? path : path.slice(0, path.lastIndexOf('/'));
        try {
          out.push({ path: own, item: read(text, own, own.slice(root.length)) });
        } catch (err) {
          console.warn(`library: ${path} left out:`, err instanceof Error ? err.message : err);
        }
      });
    }
    return out;
  };

  /** Materials saved in the game, textures beside them. */
  const saved = {
    list: async () => (await store.read<LibraryItem[]>('materials.json')) ?? [],
    write: async (items: LibraryItem[]) => {
      await store.write('materials.json', items);
      return items;
    },
  };

  const readSets = async (): Promise<SuspensionSet[]> => {
    const found = list<string>(await lua<string[]>('fs:list', { dir: `/${GAME_SETS}/`, pattern: 'set.json', depth: -1 })).map((p) => (p.startsWith('/') ? p : `/${p}`)).sort();
    if (!found.length) return [];
    const texts = list<string | false>(await lua('fs:readMany', { paths: found }));
    return found.flatMap((path, i) => {
      const dir = dirOf(path);
      try {
        const text = texts[i];
        return text ? [setFromFile(text, (JSON.parse(text) as { id?: string }).id ?? dir.slice(GAME_SETS.length + 2, -1), (file) => dir + file)] : [];
      } catch (err) {
        console.warn(`library: ${path} left out:`, err instanceof Error ? err.message : err);
        return [];
      }
    });
  };
  let lastExport: string | null = null;

  const written = (b: ExportBundle) => [...b.files.map((f) => f.path), ...b.copies.map((c) => c.to)];

  const handlers: Partial<Record<InvokeChannel, Handler>> = {
    'settings:get': () => loadSettings(),
    'settings:update': async (patch: unknown) => {
      const next = mergeSettings({ ...(await loadSettings()), ...SettingsPatchSchema.parse(patch) });
      settings = next;
      await store.write('settings.json', next);
      emit('settings:changed', next);
      return next;
    },
    'layout:load': async () => {
      const raw = await store.read('layout.json');
      const parsed = StoredLayoutSchema.safeParse(raw);
      return parsed.success && parsed.data.version === LAYOUT_VERSION ? parsed.data : null;
    },
    'layout:save': (layout: unknown) => store.write('layout.json', layout),
    'layout:reset': () => store.write('layout.json', null),
    'window:setDirty': () => undefined,
    'recent:list': () => recent.list(),
    'recent:remove': async (req: { path: string }) => {
      await store.write('recent.json', (await recent.list()).filter((r) => r.path !== req.path));
    },
    // No file dialogs in the game: projects keep to the projects folder, named after the mod.
    'project:open': async () => {
      const latest = (await recent.list())[0];
      if (!latest) return null;
      return { path: latest.path, text: await lua<string>('fs:read', { path: latest.path }), pendingFolders: [] };
    },
    'project:openRecent': async (req: { path: string }) => {
      const text = await lua<string>('fs:read', { path: req.path });
      await recent.touch(req.path, text);
      return { path: req.path, text, pendingFolders: [] };
    },
    'project:save': async (req: { path: string; text: string; thumbnail?: string | null }) => {
      await lua('fs:writeMany', { files: [{ path: req.path, text: req.text }] });
      await recent.touch(req.path, req.text, req.thumbnail);
    },
    'project:saveAs': async (req: { text: string; suggestedName: string; thumbnail?: string | null }) => {
      const path = `${PROJECTS}${slugify(req.suggestedName.replace(/\.jbforge$/i, ''))}.jbforge`;
      await lua('fs:writeMany', { files: [{ path, text: req.text }] });
      await recent.touch(path, req.text, req.thumbnail);
      return path;
    },
    'project:allowFolders': () => undefined,
    'project:readHistory': async (req: { path: string }) => ((await lua<boolean[]>('fs:exists', { paths: [`${req.path}.history`] }))[0] ? lua<string>('fs:read', { path: `${req.path}.history` }) : null),
    'project:writeHistory': (req: { path: string; text: string }) => lua('fs:writeMany', { files: [{ path: `${req.path}.history`, text: req.text }] }).then(() => undefined),
    // The game is the install: its file system is the one being read.
    'beamng:detect': () => ({ installs: [], userDir: null }),
    // What the game's performance tests wrote for the car (its info files, as the game sees them).
    'beamng:measuredFigures': async (req: { vehicle: string }) => {
      const out: Record<string, Record<string, unknown>> = {};
      for (const path of list<string>(await lua<string[]>('fs:list', { dir: `/vehicles/${req.vehicle}/`, pattern: 'info_*.json' }))) {
        const config = /info_(.+)\.json$/i.exec(path)?.[1];
        if (!config) continue;
        try {
          const figures = measuredFigures(JSON.parse(await lua<string>('fs:read', { path })));
          if (Object.keys(figures).length) out[config] = figures;
        } catch {
          // not readable: skip
        }
      }
      return out;
    },
    // The game's engine sounds and horns, read where it keeps them.
    'beamng:engineSounds': async () =>
      [...new Set(list<string>(await lua('fs:list', { dir: '/art/sound/blends/', pattern: '*.sfxBlend2D.json', depth: -1 })).flatMap((p) => BLEND.exec(p)?.[1] ?? []))].sort((a, b) => a.localeCompare(b)).map((name) => ({ name })),
    'beamng:soundSamples': async ({ name }: { name: string }) => (/^[\w .-]+$/.test(name) ? blendSamples(await lua<string>('fs:read', { path: `/art/sound/blends/${name}.sfxBlend2D.json` })) : []),
    'beamng:soundFile': async ({ path }: { path: string }) => (AUDIO.test(path) && !path.includes('..') ? bytesOf(await lua<string>('fs:read', { path: `/${path.replace(/^\/+/, '')}`, binary: true })) : null),
    'beamng:horns': async () => {
      const paths = list<string>(await lua('fs:list', { dir: '/vehicles/common/sounds/', pattern: '*.jbeam' }));
      return sortHorns(list<string | false>(await lua('fs:readMany', { paths })).flatMap((text) => (text ? hornsOf(text) : [])));
    },
    // The BeamNG Repository's version leaves the practice car out (a real car's shape isn't allowed there).
    'tutorial:demoModel': async () => {
      const [there] = list<boolean>(await lua('fs:exists', { paths: ['/ui/ui-vue/mods/jbeamForge/demo-car/demo_car.obj'] }));
      if (!there) throw new Error('The practice car isn’t in the BeamNG Repository’s version of JBeam Forge. Take the tour in the desktop app, or open your own car and use the written tutorials.');
      return { path: `${bridge.base}demo-car/demo_car.obj` };
    },
    // A saved project's models: by the path they were read from, in the game's own folders or the player's.
    'import:locateSource': async (req: { path: string; absolutePath: string }) => {
      const tries = [...new Set([req.absolutePath, req.path].map((p) => p.replace(/\\/g, '/')))].filter((p) => p.startsWith('/') && !p.includes('..'));
      const there = tries.length ? await lua<boolean[]>('fs:exists', { paths: tries }) : [];
      return tries.find((_, i) => there[i]) ?? null;
    },
    'import:readFile': async (req: { path: string }) => (await gameFile(req.path)) ?? bytesOf(await lua<string>('fs:read', { path: req.path, binary: true })),
    'import:resolveTextures': async (req: { sourcePath: string; refs: string[]; textureDirs: string[] }) => {
      const dirs = [dirOf(req.sourcePath), ...req.textureDirs.map((d) => (d.endsWith('/') ? d : `${d}/`))];
      const resolved: Record<string, string | null> = {};
      for (const ref of req.refs) {
        const name = ref.replace(/\\/g, '/');
        const candidates = name.startsWith('/') ? [name] : dirs.flatMap((d) => [d + name, d + name.split('/').pop()!]);
        const found = list<boolean>(await lua<boolean[]>('fs:exists', { paths: candidates }));
        resolved[ref] = candidates[found.indexOf(true)] ?? null;
      }
      return { resolved, truncated: false };
    },
    'sources:watch': () => undefined,
    'library:status': () => ({ scanning: false, folders: [] }),
    'library:rescan': () => ({ ok: true }),
    // The car's own original's materials, and those of cars it borrows from: the game only loads a car's own folder's.
    'beamng:gameMaterialDefs': async ({ names }: { names: string[] }) => {
      const paths = list<string>(await lua('materials:find', { names }));
      const texts = list<string | false>(await lua('fs:readMany', { paths }));
      return definitionsOf(names, paths.flatMap((path, i) => (texts[i] ? [{ path, text: texts[i] }] : [])));
    },
    'materials:library': () => saved.list(),
    'materials:saveToLibrary': async ({ name, category, def }: { name: string; category: string; def: MaterialDef }) => {
      const id = `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const copies: { from: string; to: string }[] = [];
      const stored = mapPaths({ ...def, id, origin: null }, (from) => {
        const had = copies.find((c) => c.from === from);
        if (had) return had.to;
        const file = from.split('/').pop()!;
        const to = `/${GAME_LIBRARY}/saved/${id}/${copies.some((c) => c.to.endsWith(`/${file}`)) ? `${copies.length}_` : ''}${file}`;
        copies.push({ from, to });
        return to;
      });
      if (copies.length) await lua('fs:writeMany', { files: [], copies });
      return saved.write([...(await saved.list()), { id, name, category, savedAt: new Date().toISOString(), def: stored }]);
    },
    'materials:removeFromLibrary': async ({ id }: { id: string }) => {
      const items = await saved.list();
      if (!items.some((i) => i.id === id)) return items;
      await lua('library:remove', { paths: [`/${GAME_LIBRARY}/saved/${id}`] });
      return saved.write(items.filter((i) => i.id !== id));
    },
    'materials:pack': () => readLibrary('textures', readPackMaterial).then((l) => l.map((x) => x.item)),
    'objects:list': () => readLibrary('meshes', readPackObject).then((l) => l.map((x) => x.item)),
    'scripts:library': async () => ({ scripts: (await readLibrary('scripts', (text, _folder, rel) => parseLibraryScript(text, rel))).map((x) => ({ path: x.path, source: x.path.startsWith(MY_SCRIPTS) ? ('mine' as const) : ('downloaded' as const), entry: x.item })), errors: [] }),
    'scripts:save': async ({ entry }: { entry: LibraryScript }) => {
      const path = `${MY_SCRIPTS}${slugify(entry.name)}.jbscript`;
      await lua('fs:writeMany', { files: [{ path, text: JSON.stringify(entry, null, 2) }] });
      return path;
    },
    'scripts:delete': async ({ path }: { path: string }) => {
      if (!path.startsWith(MY_SCRIPTS)) throw new Error('Only your own scripts are deleted here: take a downloaded one out in Downloads.');
      await lua('library:remove', { paths: [path] });
    },
    'scripts:reveal': () => lua('os:reveal', { path: MY_SCRIPTS }),
    'extensions:list': () => [],
    'taxonomy:getUser': async () => (await store.read<TaxonomyEntry[]>('kinds.json')) ?? [],
    'taxonomy:saveUser': async ({ entries }: { entries: TaxonomyEntry[] }) => {
      await store.write('kinds.json', entries);
      return entries;
    },
    // Engines, gearboxes, suspensions and panels the desktop app sent here.
    'suspension:catalogue': async () => (await readSets()).filter((s) => s.kind === 'suspension'),
    'powertrain:catalogue': async () => (await readSets()).filter((s) => s.kind === 'engine' || s.kind === 'gearbox'),
    'panels:catalogue': async () => (await readSets()).filter((s) => s.kind === 'panel'),
    'suspension:set': async ({ id }: { id: string }) => {
      const set = (await readSets()).find((s) => s.id === id);
      if (!set) return null;
      const dir = dirOf(set.jbeam);
      const [parts, anchors, options, held] = list<string | false>(await lua('fs:readMany', { paths: ['jbeam.json', 'anchors.json', 'options.json', 'held.json'].map((f) => dir + f) }));
      if (!parts) return null;
      let holds = held ? (JSON.parse(held) as string[]) : [];
      if (set.cut !== HELD_RULE) {
        // Cut by an older version: what the car's body held of it is found again, once.
        const again = await heldAgain(lua, set, JSON.parse(parts) as Record<string, JbeamObject>).catch(() => null);
        if (again) {
          holds = again;
          const file = JSON.parse(await lua<string>('fs:read', { path: `${dir}set.json` })) as Record<string, unknown>;
          await lua('fs:writeMany', { files: [{ path: `${dir}held.json`, text: JSON.stringify(again) }, { path: `${dir}set.json`, text: JSON.stringify({ ...file, cut: HELD_RULE }) }] });
        }
      }
      return { parts: JSON.parse(parts) as unknown, anchors: anchors ? (JSON.parse(anchors) as unknown) : {}, root: set.part, held: holds, ...(options ? { options: JSON.parse(options) as unknown } : {}) };
    },
    'clipboard:writeText': ({ text }: { text: string }) => lua('os:clipboard', { text }),
    'export:reveal': () => (lastExport ? lua('os:reveal', { path: lastExport }) : undefined),
    'shell:showItemInFolder': ({ path }: { path: string }) => lua('os:reveal', { path }),
    'beamng:logReport': async ({ vehicle }: { vehicle: string }) => ({ ...vehicleLogReport(await lua<string>('log:read'), vehicle), logTime: Date.now() }),
    // Export → Install: straight into the game's mods folder, mounted at once.
    'export:install': async (bundle: ExportBundle) => {
      // Over the copy the desktop app installed, when there is one: with both there the game would mix the two.
      const slug = slugify(bundle.slug);
      const marker = 'jbforge-export.json';
      const [desktops] = await lua<boolean[]>('fs:exists', { paths: [`/mods/unpacked/${slug}/${marker}`] });
      const root = `/mods/unpacked/${desktops ? slug : `jbeam_forge_${slug}`}/`;
      const said: ExportBundle['files'][number] = { path: marker, text: JSON.stringify({ generator: 'JBeam Forge', slug, exportedAt: new Date().toISOString() }, null, 2) };
      const bytes = await lua<number>('fs:writeMany', {
        files: [said, ...bundle.files].map((f) => ({ path: root + f.path, ...(f.base64 !== undefined ? { base64: f.base64 } : { text: f.text ?? '' }) })),
        copies: bundle.copies.map((c) => ({ from: c.from, to: root + c.to })),
      });
      await lua('fs:prune', { root, keep: [...written(bundle), marker] });
      await lua('mods:refresh');
      const clashes = list<string>(await lua<string[]>('mods:clashes', { slug: bundle.slug, own: root.split('/').at(-2) }));
      lastExport = root;
      return { path: root, bytes, ...(clashes.length ? { clashes } : {}) };
    },
    // Save .zip / JBeam only: a real zip in the game's user folder, outside mods/ so the game
    // doesn't load it. Its files are put together in a folder beside it, gone once it is written.
    'export:zip': async (bundle: ExportBundle) => {
      const name = `${slugify(bundle.slug)}${bundle.files.some((f) => f.path.endsWith('/README_jbeam_only.txt')) ? '_jbeam_only' : ''}`;
      const root = `/jbeam_forge_exports/${name}_writing/`;
      const to = `/jbeam_forge_exports/${name}.zip`;
      await lua<number>('fs:writeMany', {
        files: bundle.files.map((f) => ({ path: root + f.path, ...(f.base64 !== undefined ? { base64: f.base64 } : { text: f.text ?? '' }) })),
        copies: bundle.copies.map((c) => ({ from: c.from, to: root + c.to })),
      });
      const bytes = await lua<number>('fs:zip', { root, to, files: written(bundle) });
      lastExport = to;
      return { path: to, bytes };
    },
  };

  const game = {
    vehicle: () => lua<GameVehicle | null>('vehicle:current').then(gameVehicle),
    /** The driven car's suspensions, engine and gearbox cut into the set folder the pickers read, and a model of the rest. */
    cutCar: (car: GameVehicle) => cutDrivenCar(lua, car),
    /** The cars the pickers can take parts from, and each one's suspensions, engines and gearboxes put with the sets. */
    cars: async () => list<GameCar>(await lua('cars:list')),
    takeSets: async (cars: readonly GameCar[], onCar: (car: GameCar, i: number) => boolean) => {
      const shared = await readShared(lua);
      const out = { added: 0, failed: [] as string[] };
      for (const [i, car] of cars.entries()) {
        if (!onCar(car, i)) break;
        try {
          out.added += await cutCarSets(lua, car, shared);
        } catch (err) {
          console.warn(`${car.model}: its suspensions, engines and gearboxes could not be taken:`, err);
          out.failed.push(car.name);
        }
      }
      return out;
    },
    spawn: (model: string, config?: string, stay?: boolean) => lua<void>('vehicle:spawn', { model, ...(config ? { config } : {}), ...(stay ? { stay } : {}) }),
    measure: (model: string, config?: string) => lua<{ model: string; config: string }>('vehicle:measure', { model, ...(config ? { config } : {}) }),
    model: () => lua<string | null>('vehicle:model'),
    configs: () =>
      lua<{ model: string; name: string; current: Maybe<string>; ready: boolean; configs: { file: string; name: string }[] } | null>('vehicle:configs').then((c) => (c ? { ...c, current: c.current || null, configs: list<{ file: string; name: string }>(c.configs) } : null)),
    telemetry: () => lua<Record<string, unknown> | null>('vehicle:telemetry'),
    checks: (wait = 0, only: string[] = []) => lua<{ started: boolean }>('vehicle:checks', { wait, only }),
    checksStatus: () => lua<{ stage: string; checks: Record<string, CheckResult> } | null>('vehicle:checksStatus'),
    tune: (set: Tune) => lua<void>('vehicle:tune', set),
    tuned: () => lua<{ set: Tune; found?: TuneFound } | null>('vehicle:tuned'),
    measureStatus: () => lua<{ stage: string; result?: { info?: Record<string, number> } } | null>('vehicle:measureStatus'),
    /** What the desktop app put here of one kind: the in-game Downloads lists it. */
    library: async (kind: ContentKind): Promise<GameLibraryItem[]> => {
      if (kind === 'scripts') return (await readLibrary(kind, (text, _folder, rel) => parseLibraryScript(text, rel))).map(({ path, item }) => ({ path, name: item.label, category: item.category }));
      const items: { path: string; item: { name: string; category: string } }[] = kind === 'textures' ? await readLibrary(kind, readPackMaterial) : await readLibrary(kind, readPackObject);
      return items.map(({ path, item }) => ({ path, name: item.name, category: item.category }));
    },
    libraryRemove: async (kind: ContentKind, paths: string[]) => {
      await lua<number>('library:remove', { paths });
      emit('content:changed', { kind });
    },
    close: () => lua<void>('ui:close'),
    draw: (structure: { nodes: [number, number, number][]; beams: [number, number][] } | null) => lua<void>('world:draw', structure),
    look: (look: WorldLook | null) => lua<void>('world:look', look ?? {}),
    car: () => lua<{ id: number; model: string; config: string } | null>('world:car'),
  };

  bridge.on('JBeamForgeEvent', (payload) => {
    const p = payload as { event?: string } | null;
    if (p?.event === 'vehicle:changed') emit('status:message', { text: 'The car in the game changed.', tone: 'info' });
    if (p?.event === 'measured') emit('status:message', { text: 'The game measured the car: export again to put its figures in the mod.', tone: 'success' });
    if (p?.event === 'checks') emit('status:message', checksMessage((payload as { payload?: { checks?: Record<string, CheckResult> } }).payload?.checks ?? {}));
  });

  return {
    async invoke(channel: InvokeChannel, req?: unknown): Promise<IpcResult<never>> {
      const handler = handlers[channel];
      if (!handler) return { ok: false, error: { message: `Not in the in-game version of JBeam Forge yet (${channel}).`, code: NOT_HERE } };
      try {
        return { ok: true, value: (await handler(req as never)) as never };
      } catch (err) {
        return { ok: false, error: { message: err instanceof Error ? err.message : String(err) } };
      }
    },
    on(channel: EventChannel, listener: (payload: never) => void) {
      const set = listeners.get(channel) ?? new Set();
      set.add(listener as (payload: unknown) => void);
      listeners.set(channel, set);
      return () => set.delete(listener as (payload: unknown) => void);
    },
    harness: false,
    isDev: false,
    ingame: true,
    game,
  };
}
