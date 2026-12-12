import { copyFile, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { SuspensionSet } from '@shared/ipc-contract';
import { GAME_SETS, setFolder } from '@shared/content/sets';
import type { ContentKind, InstalledContent } from '@shared/content/manifest';
import { GAME_LIBRARY } from '@shared/content/library';
import { safeJoin } from '../beamng/zip';

/**
 * Downloaded packs, put where JBeam Forge in the game finds them: the game's interface can't reach
 * the internet, so the desktop app downloads and the in-game version reads from the user folder.
 * Items already there are replaced; anything else in the folder is left alone.
 */
export async function copyToGame(kind: ContentKind, from: string, installed: InstalledContent, userDir: string): Promise<{ items: number; dir: string }> {
  const dir = join(userDir, ...GAME_LIBRARY.split('/'), kind);
  let items = 0;
  for (const { dir: item } of Object.values(installed.items)) {
    const to = safeJoin(dir, item);
    await rm(to, { recursive: true, force: true });
    await mkdir(dirname(to), { recursive: true });
    await cp(safeJoin(from, item), to, { recursive: true });
    items++;
  }
  return { items, dir };
}

/** One engine, gearbox, suspension or panel cut from the game's cars, for the in-game version to fit. */
export async function copySetToGame(set: SuspensionSet, userDir: string): Promise<{ dir: string }> {
  const from = dirname(set.jbeam);
  const to = safeJoin(join(userDir, ...GAME_SETS.split('/')), setFolder(set.id));
  await rm(to, { recursive: true, force: true });
  await mkdir(dirname(to), { recursive: true });
  await cp(from, to, { recursive: true });
  // The brand's logo is kept beside the cars, not in the set: it comes along under its own name.
  const file = JSON.parse(await readFile(join(to, 'set.json'), 'utf8')) as Record<string, unknown>;
  let logo: string | null = null;
  if (set.logo) {
    logo = basename(set.logo);
    await copyFile(set.logo, join(to, logo)).catch(() => (logo = null));
  }
  await writeFile(join(to, 'set.json'), JSON.stringify({ ...file, id: set.id, logo }));
  return { dir: to };
}
