import { copyFile, readFile, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { IngameStatus } from '@shared/beamng';
import { withZip } from './zip';

/**
 * JBeam Forge inside BeamNG.drive comes with the desktop app (resources/ingame/jbeam_forge.zip,
 * built by scripts/build-ingame.mjs) and is kept at the same version: installing or updating it
 * puts that zip in the game's mods folder as mods/jbeam_forge.zip.
 */

export const INGAME_ZIP = 'jbeam_forge.zip';
const VERSION_FILE = 'jbeamforge-version.json';
/**
 * The BeamNG Repository's version (scripts/build-ingame.mjs → jbeam_forge_repo.zip): the game puts
 * it in mods/repo/ and keeps it up to date itself. It carries its version under scripts/, as the
 * Repository wants nothing loose at the top of a mod.
 */
export const REPO_ZIP = 'jbeam_forge_repo.zip';
export const REPO_VERSION_FILE = 'scripts/jbeamForge/jbeamforge-version.json';

async function exists(p: string): Promise<boolean> {
  return stat(p).then(
    () => true,
    () => false,
  );
}

const versionOf = (text: string): string | null => {
  try {
    const v = (JSON.parse(text) as { version?: unknown }).version;
    return typeof v === 'string' ? v : null;
  } catch {
    return null;
  }
};

/** The version inside an in-game zip (null when it has none or can't be read). */
export async function zipVersion(path: string, file = VERSION_FILE): Promise<string | null> {
  if (!(await exists(path))) return null;
  try {
    return await withZip(path, async (zip) => versionOf((await zip.readBuffer(file, 64 * 1024)).toString('utf8')));
  } catch {
    return null;
  }
}

/** The same file, byte for byte (a build of the same version can still differ). */
export async function sameZip(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([a, b].map((p) => readFile(p).catch(() => null)));
  return !!x && !!y && x.equals(y);
}

/** Compare dotted versions ("0.16.0" < "0.16.1"); anything unreadable counts as oldest. */
export function newer(a: string | null, b: string | null): boolean {
  if (!a) return false;
  if (!b) return true;
  const pa = a.split(/[.-]/).map((x) => Number.parseInt(x, 10) || 0);
  const pb = b.split(/[.-]/).map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  return false;
}

export async function ingameStatus(bundledZip: string, modsDir: string | null): Promise<IngameStatus> {
  const bundled = await zipVersion(bundledZip);
  if (!modsDir) return { bundled, installed: null, modsDir: null, unpacked: false, updateAvailable: false, repository: false };
  // Installed from the Repository: that copy is the one the game loads, and the Repository updates it.
  // A copy of this app's beside it would load twice, so the only thing to do is take that one out.
  const repoZip = join(modsDir, 'repo', REPO_ZIP);
  if (await exists(repoZip)) {
    const ours = (await exists(join(modsDir, INGAME_ZIP))) || (await exists(join(modsDir, 'unpacked', 'jbeam_forge', VERSION_FILE)));
    return { bundled, installed: (await zipVersion(repoZip, REPO_VERSION_FILE)) ?? '?', modsDir, unpacked: false, updateAvailable: ours, repository: true };
  }
  const zipped = await zipVersion(join(modsDir, INGAME_ZIP));
  const unpackedFile = join(modsDir, 'unpacked', 'jbeam_forge', VERSION_FILE);
  const unpacked = await exists(unpackedFile);
  const installed = zipped ?? (unpacked ? versionOf(await readFile(unpackedFile, 'utf8').catch(() => '')) : null);
  return { bundled, installed, modsDir, unpacked, updateAvailable: !!installed && newer(bundled, installed), repository: false };
}

/** Take out the copies this app put in the game (mods/jbeam_forge.zip, mods/unpacked/jbeam_forge). */
async function removeOurs(modsDir: string): Promise<void> {
  await rm(join(modsDir, INGAME_ZIP), { force: true });
  const unpacked = join(modsDir, 'unpacked', 'jbeam_forge');
  if (await exists(join(unpacked, VERSION_FILE))) await rm(unpacked, { recursive: true, force: true });
}

/** Put the bundled in-game version in the mods folder (replacing an older one). */
export async function installIngame(bundledZip: string, modsDir: string): Promise<IngameStatus> {
  // The Repository's copy is in charge: leave it, and take ours out so the game loads one.
  if (await exists(join(modsDir, 'repo', REPO_ZIP))) {
    await removeOurs(modsDir);
    return ingameStatus(bundledZip, modsDir);
  }
  if (!(await exists(bundledZip))) throw new Error('This copy of JBeam Forge doesn’t include the in-game version (build it with npm run build:ingame).');
  const dest = join(modsDir, INGAME_ZIP);
  const part = `${dest}.part`;
  await copyFile(bundledZip, part);
  try {
    await rename(part, dest);
  } catch (err) {
    await rm(part, { force: true });
    if ((err as NodeJS.ErrnoException).code === 'EBUSY' || (err as NodeJS.ErrnoException).code === 'EPERM') throw new Error('BeamNG.drive is using the in-game version right now. Close the game and try again.');
    throw err;
  }
  // An unpacked copy of ours (from building it by hand) would load twice: the zip replaces it.
  const unpacked = join(modsDir, 'unpacked', 'jbeam_forge');
  if (await exists(join(unpacked, VERSION_FILE))) await rm(unpacked, { recursive: true, force: true });
  return ingameStatus(bundledZip, modsDir);
}
