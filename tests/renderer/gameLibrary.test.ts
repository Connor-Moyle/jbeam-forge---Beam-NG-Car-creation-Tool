import { describe, expect, it } from 'vitest';
import { packId, readPackMaterial, readPackObject } from '../../src/shared/content/library';
import { defaultLayer, defaultMaterial } from '../../src/shared/materials/schema';
import { createGameForge, type GameBridge } from '../../src/ingame/platform';

/** What the in-game version keeps and lists, over a stand-in for the game's side. */

const material = (name: string, map = 'textures/c.png') => JSON.stringify({ version: 1, name, category: 'Paint', def: defaultMaterial('x', name.toLowerCase(), { layers: [defaultLayer({ maps: { baseColorMap: map } })] }) });

describe('packs inside the game', () => {
  const base = '/settings/jbeamForge/library/';
  const files: Record<string, string> = {
    [`${base}textures/Paint/Gold/material.json`]: material('Gold'),
    [`${base}textures/Paint/Broken/material.json`]: '{',
    [`${base}textures/Paint/Gold/textures/c.png`]: 'png',
    [`${base}meshes/Wheels/Rims/Star/object.json`]: JSON.stringify({ version: 1, name: 'Star', category: 'Rims', group: 'Wheels', mesh: 'star.obj', material: null }),
  };
  const removed: unknown[] = [];
  const bridge: GameBridge = {
    base: '',
    on: () => () => undefined,
    call: (channel, req) => {
      const q = req as { dir?: string; paths?: string[] };
      const value = channel === 'fs:list' ? Object.keys(files).filter((p) => p.startsWith(q.dir!)) : channel === 'fs:readMany' ? q.paths!.map((p) => files[p] ?? false) : channel === 'library:remove' ? (removed.push(q.paths), 1) : null;
      // An empty Lua table arrives as an object.
      return Promise.resolve({ ok: true, value: Array.isArray(value) && !value.length ? {} : value });
    },
  };
  const forge = createGameForge(bridge);

  it('lists them for the Materials library and Objects, paths made whole, a broken one left out', async () => {
    const mats = await forge.invoke('materials:pack');
    expect(mats.ok && (mats.value as { name: string }[]).map((m) => m.name)).toEqual(['Gold']);
    expect(JSON.stringify(mats)).toContain(`${base}textures/Paint/Gold/textures/c.png`);
    const objects = await forge.invoke('objects:list');
    expect(objects).toMatchObject({ ok: true, value: [{ name: 'Star', mesh: `${base}meshes/Wheels/Rims/Star/star.obj` }] });
    expect(await forge.invoke('scripts:library')).toMatchObject({ ok: true, value: { scripts: [] } });
  });

  it('lists them in Downloads and removes one by its folder', async () => {
    const game = (forge as unknown as { game: { library: (k: string) => Promise<{ path: string; name: string }[]>; libraryRemove: (k: string, p: string[]) => Promise<void> } }).game;
    const [gold] = await game.library('textures');
    expect(gold).toEqual({ path: `${base}textures/Paint/Gold`, name: 'Gold', category: 'Paint' });
    await game.libraryRemove('textures', [gold!.path]);
    expect(removed).toEqual([[`${base}textures/Paint/Gold`]]);
  });

  it('refuses a pack whose files point outside its own folder', () => {
    expect(() => readPackMaterial(material('Evil', '../../../../mods/x.png'), '/lib/x', 'x')).toThrow(/outside/);
    expect(() => readPackObject(JSON.stringify({ version: 1, name: 'E', category: '', group: '', mesh: 'C:/x.obj', material: null }), '/lib/x', 'x')).toThrow(/outside/);
    expect(packId('pack', 'A/B', 64)).not.toBe(packId('pack', 'A-B', 64));
  });
});

/** The game's files, as jbeamForge.lua reads and writes them. */
function gameWith(files: Record<string, string>) {
  const asked: [string, unknown][] = [];
  const at = (key: string) => `/settings/jbeamForge/${key}`;
  const bridge: GameBridge = {
    base: '',
    on: () => () => undefined,
    call: (channel, req) => {
      asked.push([channel, req]);
      const q = req as { dir: string; pattern: string; paths: string[]; key: string; text: string; files: { path: string; text: string }[]; copies?: { from: string; to: string }[] };
      let value: unknown = null;
      if (channel === 'fs:list') value = Object.keys(files).filter((p) => p.startsWith(q.dir) && (q.pattern === '*' || p.endsWith(`/${q.pattern}`)));
      else if (channel === 'fs:readMany') value = q.paths.map((p) => files[p] ?? false);
      else if (channel === 'fs:exists') value = q.paths.map((p) => p in files);
      else if (channel === 'store:read') value = files[at(q.key)] ?? null;
      else if (channel === 'store:write') files[at(q.key)] = q.text;
      else if (channel === 'fs:writeMany') {
        for (const f of q.files) files[f.path] = f.text;
        for (const c of q.copies ?? []) files[c.to] = files[c.from]!;
      } else if (channel === 'library:remove') for (const p of q.paths) for (const f of Object.keys(files)) if (f === p || f.startsWith(`${p}/`)) delete files[f];
      return Promise.resolve({ ok: true, value: Array.isArray(value) && !value.length ? {} : value });
    },
  };
  const forge = createGameForge(bridge);
  const ask = async (channel: string, req?: unknown) => {
    const r = await forge.invoke(channel as 'settings:get', req as undefined);
    if (!r.ok) throw new Error(r.error.message);
    return r.value as unknown;
  };
  return { files, asked, ask };
}

describe('engines and suspensions sent to the game', () => {
  const dir = '/settings/jbeamForge/library/sets/etk800/engine/';
  const set = { id: 'etk800/engine', kind: 'engine', slotType: 'e', vehicle: 'etk800', vehicleName: 'ETK 800', brand: 'ETK', logo: null, axle: 'any', type: 'I6', name: '3.0', part: 'root', parts: ['root'], mesh: 'mesh.dae' };

  it('are listed by kind, and their jbeam read', async () => {
    const { ask } = gameWith({ [`${dir}set.json`]: JSON.stringify(set), [`${dir}jbeam.json`]: '{"root":{"slotType":"e"}}', [`${dir}anchors.json`]: '{"b1":[0,1,2]}', '/settings/jbeamForge/library/sets/x/y/set.json': '{' });
    expect(await ask('powertrain:catalogue')).toMatchObject([{ id: 'etk800/engine', mesh: `${dir}mesh.dae` }]);
    expect(await ask('suspension:catalogue')).toEqual([]);
    expect(await ask('suspension:set', { id: 'etk800/engine' })).toEqual({ parts: { root: { slotType: 'e' } }, anchors: { b1: [0, 1, 2] }, root: 'root', held: [] });
    expect(await ask('suspension:set', { id: 'nope' })).toBeNull();
  });
});

describe('what is saved in the game', () => {
  it('a material, with its textures beside it, and gone again when removed', async () => {
    const { ask, files } = gameWith({ '/art/red.png': 'red', '/vehicles/common/glass.png': 'glass' });
    const def = defaultMaterial('a', 'red', { layers: [defaultLayer({ maps: { baseColorMap: '/art/red.png', normalMap: '/vehicles/common/glass.png' } })] });
    const items = (await ask('materials:saveToLibrary', { name: 'Red', category: 'Paint', def })) as { id: string; def: typeof def }[];
    const copy = items[0]!.def.layers[0]!.maps.baseColorMap!;
    expect(files[copy]).toBe('red');
    expect(items[0]!.def.layers[0]!.maps.normalMap).toBe('/vehicles/common/glass.png');
    expect(await ask('materials:library')).toHaveLength(1);
    expect(await ask('materials:removeFromLibrary', { id: items[0]!.id })).toEqual([]);
    expect(files[copy]).toBeUndefined();
  });

  it('a script is mine, and only mine can be deleted', async () => {
    const { ask, files } = gameWith({});
    const path = (await ask('scripts:save', { entry: { name: 'My Lights' } })) as string;
    expect(path).toBe('/settings/jbeamForge/library/scripts/mine/my_lights.jbscript');
    await expect(ask('scripts:delete', { path: '/settings/jbeamForge/library/scripts/theirs.jbscript' })).rejects.toThrow(/Downloads/);
    await ask('scripts:delete', { path });
    expect(files).toEqual({});
  });
});

describe('a saved project opened inside the game', () => {
  it('finds its models where they were read from, and nowhere outside the game', async () => {
    const { ask } = gameWith({ '/vehicles/bx/bx.dae': 'x' });
    const at = (path: string, absolutePath = path) => ask('import:locateSource', { projectPath: null, path, absolutePath });
    expect(await at('bx.dae', '/vehicles/bx/bx.dae')).toBe('/vehicles/bx/bx.dae');
    expect(await at('/vehicles/bx/gone.dae')).toBeNull();
    expect(await at('C:\\cars\\my.dae')).toBeNull();
    expect(await at('/vehicles/../bx.dae')).toBeNull();
  });
});
