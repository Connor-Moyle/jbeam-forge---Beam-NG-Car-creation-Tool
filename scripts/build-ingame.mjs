#!/usr/bin/env node
/**
 * Build JBeam Forge for inside BeamNG.drive and assemble the mod:
 *
 *   npm run build:ingame        → release/ingame/jbeam_forge/ (unpacked), release/jbeam_forge_ingame.zip
 *                                 and release/jbeam_forge_repo.zip (for the BeamNG Repository)
 *
 * The mod: the game side (ingame/mod: Lua, the F10 key, the screen's Vue wrapper), the app's
 * screens built as one module (vite.ingame.config.ts → forge.mjs, forge.css and its workers) and
 * the practice car. Drop the zip in the game's mods folder, or the folder in mods/unpacked.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import yazl from 'yazl';

const ROOT = join(fileURLToPath(import.meta.url), '..', '..');
const out = join(ROOT, 'release', 'ingame', 'jbeam_forge');
const ui = join(out, 'ui', 'ui-vue', 'mods', 'jbeamForge');

execFileSync(process.execPath, [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--config', 'vite.ingame.config.ts'], { cwd: ROOT, stdio: 'inherit' });

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(ROOT, 'ingame', 'mod'), out, { recursive: true });
cpSync(join(ROOT, 'out', 'ingame'), ui, { recursive: true });
cpSync(join(ROOT, 'assets', 'demo-car'), join(ui, 'demo-car'), { recursive: true });
// Which version this is: the desktop app compares it with its own to keep the game's copy up to date.
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
writeFileSync(join(out, 'jbeamforge-version.json'), `${JSON.stringify({ version }, null, 2)}\n`);

const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(p);
  }
};
walk(out);
/** Zip `entries` ([file on disk, path in the zip]) to `zipPath`. */
const zipUp = (zipPath, entries) =>
  new Promise((resolve, reject) => {
    const zip = new yazl.ZipFile();
    for (const [file, name] of entries) zip.addFile(file, name);
    zip.end();
    zip.outputStream.pipe(createWriteStream(zipPath)).on('close', resolve).on('error', reject);
  });
const inZip = (f) => relative(out, f).split('\\').join('/');
const report = (zipPath, count) => console.log(`${count} files → ${relative(ROOT, zipPath)} (${(statSync(zipPath).size / 1e6).toFixed(1)} MB)`);

const zipPath = join(ROOT, 'release', 'jbeam_forge_ingame.zip');
await zipUp(zipPath, files.map((f) => [f, inZip(f)]));
report(zipPath, files.length);

// For the BeamNG Repository (its rules: https://beamng.com/game/support/policies/modding-guidelines/).
// The same mod, less the practice car (a real car's shape, which the Repository doesn't take; the tour
// says so in the game) and with nothing loose at the top: the version goes under scripts/.
// Keep the name: the Repository replaces a mod by its zip name.
const repoPath = join(ROOT, 'release', 'jbeam_forge_repo.zip');
const repo = files
  .map((f) => [f, inZip(f)])
  .filter(([, name]) => !name.startsWith('ui/ui-vue/mods/jbeamForge/demo-car/'))
  .map(([f, name]) => [f, name === 'jbeamforge-version.json' ? 'scripts/jbeamForge/jbeamforge-version.json' : name]);
if (repo.some(([, name]) => !name.includes('/'))) throw new Error('the Repository zip has a loose file at its top');
await zipUp(repoPath, repo);
report(repoPath, repo.length);
if (!existsSync(join(ui, 'forge.mjs'))) throw new Error('forge.mjs missing from the mod');
