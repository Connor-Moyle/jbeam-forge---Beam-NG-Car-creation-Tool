import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { copySetToGame, copyToGame } from '../../src/main/content/toGame';
import { setFolder, setFromFile } from '../../src/shared/content/sets';
import { emptyInstalled, type InstalledContent } from '../../src/shared/content/manifest';
import { defaultLayer, defaultMaterial } from '../../src/shared/materials/schema';

/** Packs in the game: the desktop app copies them over, the in-game version lists and removes them. */

const material = (name: string, map = 'textures/c.png') => JSON.stringify({ version: 1, name, category: 'Paint', def: defaultMaterial('x', name.toLowerCase(), { layers: [defaultLayer({ maps: { baseColorMap: map } })] }) });

describe('Use in the game too', () => {
  let root: string;
  beforeEach(async () => void (root = await mkdtemp(join(tmpdir(), 'jbf-togame-'))));
  afterEach(() => rm(root, { recursive: true, force: true }));

  it('copies each downloaded item, replaces an older copy whole, and leaves what else is there', async () => {
    const from = join(root, 'content', 'textures');
    await mkdir(join(from, 'Paint', 'Gold', 'textures'), { recursive: true });
    await writeFile(join(from, 'Paint', 'Gold', 'material.json'), material('Gold'));
    await writeFile(join(from, 'Paint', 'Gold', 'textures', 'c.png'), 'new');
    const user = join(root, 'user');
    const there = join(user, 'settings', 'jbeamForge', 'library', 'textures');
    await mkdir(join(there, 'Paint', 'Gold'), { recursive: true });
    await writeFile(join(there, 'Paint', 'Gold', 'stale.png'), 'old');
    await mkdir(join(there, 'Mine'), { recursive: true });
    await writeFile(join(there, 'Mine', 'own.txt'), 'kept');
    const installed: InstalledContent = { ...emptyInstalled('textures'), items: { gold: { sha256: 'a'.repeat(64), dir: 'Paint/Gold', size: 1, installedAt: '' } } };
    const r = await copyToGame('textures', from, installed, user);
    expect(r.items).toBe(1);
    expect(await readFile(join(there, 'Paint', 'Gold', 'textures', 'c.png'), 'utf8')).toBe('new');
    await expect(readFile(join(there, 'Paint', 'Gold', 'stale.png'))).rejects.toThrow();
    expect(await readFile(join(there, 'Mine', 'own.txt'), 'utf8')).toBe('kept');
    const bad: InstalledContent = { ...installed, items: { x: { ...installed.items.gold!, dir: '../../mods' } } };
    await expect(copyToGame('textures', from, bad, user)).rejects.toThrow();
  });

  it('an engine goes over whole, and reads back as the same one', async () => {
    const from = join(root, 'parts', 'sets', 'etk800', 'engine');
    await mkdir(from, { recursive: true });
    await writeFile(join(root, 'parts', 'sets', 'logo.png'), 'logo');
    const file = { kind: 'engine', slotType: 'etk_engine', vehicle: 'etk800', vehicleName: 'ETK 800', brand: 'ETK', logo: '../../logo.png', axle: 'any', type: 'I6', name: '3.0 I6', part: 'p', parts: ['p'], mesh: 'mesh.dae' };
    await writeFile(join(from, 'set.json'), JSON.stringify(file));
    await writeFile(join(from, 'jbeam.json'), '{"p":{}}');
    await writeFile(join(from, 'mesh.dae'), 'dae');
    const set = setFromFile(JSON.stringify(file), 'import:ab12/etk800/engine', (f) => join(from, f));
    const { dir } = await copySetToGame(set, join(root, 'user'));
    expect(dir).toBe(join(root, 'user', 'settings', 'jbeamForge', 'library', 'sets', 'import_ab12', 'etk800', 'engine'));
    const text = await readFile(join(dir, 'set.json'), 'utf8');
    expect(JSON.parse(text)).toMatchObject({ id: set.id, logo: 'logo.png', mesh: 'mesh.dae' });
    expect(await readFile(join(dir, 'logo.png'), 'utf8')).toBe('logo');
    expect(await readFile(join(dir, 'mesh.dae'), 'utf8')).toBe('dae');
    // An id can't climb out of the folder.
    expect(setFolder('../../mods/x')).not.toContain('..');
  });
});
