#!/usr/bin/env node
/**
 * The README's and forum post's pictures, taken again: the practice car with the game's
 * suspension and engine on it, in each workspace. Runs the BUILT app with a throwaway
 * userData folder (the first scan of the game takes a few minutes). ingame.png is taken in the game, by hand.
 *
 * Usage: node scripts/dev/doc-shots.mjs --beamng-install="<game folder>" [--out=docs/images] [--size=1600x900]
 */
import { _electron } from 'playwright-core';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(import.meta.url), '..', '..', '..');
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const outDir = join(ROOT, arg('out') ?? join('docs', 'images'));
const [width, height] = (arg('size') ?? '1600x900').split('x').map(Number);
const userData = mkdtempSync(join(tmpdir(), 'jbforge-shots-'));
mkdirSync(outDir, { recursive: true });

const install = arg('beamng-install');
if (!install) throw new Error('--beamng-install="<game folder>" is needed: the pictures show a car with the game\'s parts on it.');
const fakeLocalAppData = join(userData, 'fake-localappdata');
mkdirSync(join(fakeLocalAppData, 'BeamNG', 'BeamNG.drive', 'current'), { recursive: true });

const app = await _electron.launch({
  args: ['.'],
  cwd: ROOT,
  env: {
    ...process.env,
    JBFORGE_USER_DATA: userData,
    JBFORGE_HARNESS: '1',
    ELECTRON_RENDERER_URL: '',
    JBFORGE_LOCALAPPDATA: fakeLocalAppData,
    JBFORGE_STEAM_ROOTS: '',
    JBFORGE_GITHUB_API: 'http://127.0.0.1:9/api',
    JBFORGE_GITHUB_RAW: 'http://127.0.0.1:9/raw',
    JBFORGE_CONTENT_DIR: join(userData, 'content'),
  },
  timeout: 30_000,
});
const page = await app.firstWindow();
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
const win = await app.browserWindow(page);
await win.evaluate((w, [cw, ch]) => w.setContentSize(cw, ch), [width, height]);

const hook = (fn, ...args) => page.evaluate(([f, a]) => window.__jbforgeTest[f](...a), [fn, args]);
const shot = async (name) => {
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(outDir, `${name}.png`) });
  console.log('shot', name);
};
const attempt = async (name, fn) => {
  try {
    await fn();
  } catch (err) {
    console.log(`skipped ${name}: ${String(err.message).split('\n')[0]}`);
  }
};

const view = async (dir) => {
  await page.keyboard.press('Escape'); // puts the move arrows away
  await hook('viewFrom', dir);
  await page.waitForTimeout(1200);
};
const workspace = async (id) => {
  await page.getByTestId(`workspace-${id}`).click();
  await page.waitForTimeout(1200);
  const skip = page.getByTestId('guide-skip');
  if (await skip.count()) await skip.first().click();
};
// The direction the camera looks from: across the car, up, along it.
const FRONT = [0.9, 0.42, 1.2];

await page.waitForSelector('[data-view=home][data-testid=app-ready]', { timeout: 30_000 });
const invoke = (channel, req) => page.evaluate(async ([c, r]) => (await window.forge.invoke(c, r)).value, [channel, req]);
await invoke('settings:update', { beamngInstallDir: install, tutorialSeen: true });
await shot('home');
for (let i = 0; i < 9000; i++) {
  if (!(await invoke('library:status')).scanning && (await invoke('suspension:catalogue')).length) break;
  await page.waitForTimeout(100);
}
await page.getByTestId('home-tour').click();
await page.waitForSelector('[data-testid=tour-card]');
await page.getByRole('button', { name: 'Skip the tutorial' }).click();
for (let i = 0; i < 300 && (await hook('sceneStats')).meshes < 30; i++) await page.waitForTimeout(100);
await hook('applyPreset', 'modelling');
await page.getByTestId('scene-classify').click();
await shot('classify');
await page.getByTestId('classify-apply').click();
await page.getByTestId('toolbar-generate').click();
for (let i = 0; i < 1800 && !(await hook('projectDoc')).nodes.length; i++) await page.waitForTimeout(100);
await page.waitForTimeout(1500);
await view(FRONT);
await shot('hero');
await shot('tree');

await attempt('materials', async () => {
  await workspace('materials');
  await page.getByTestId('toolbar-view-structure').click();
  await page.getByTestId('material-row').first().click();
  await view(FRONT);
  await shot('materials');
  await page.getByTestId('toolbar-view-structure').click();
});
await attempt('jbeam', async () => {
  await workspace('jbeam');
  await view(FRONT);
  await shot('edit');
});
await hook('setUpAxles');
for (const [target, id] of [['axle:0', 'etk800/etk800_suspension_F'], ['axle:1', 'etki/etki_suspension_R'], ['engine', 'etk800/etk_engine_v8_4.4_petrol']]) await attempt(`fit ${id}`, () => hook('fitSet', target, id));
await page.waitForTimeout(2000);
await attempt('suspension', async () => {
  await workspace('suspension');
  await page.getByTestId('toolbar-view-structure').click();
  await page.getByTestId('toolbar-view-xray').click();
  const back = page.getByTestId('suspension-picker').getByRole('button', { name: 'Back' });
  if (await back.count()) await back.first().click();
  await view(FRONT);
  await shot('suspension');
  await page.getByTestId('toolbar-view-xray').click();
});
await attempt('engine', async () => {
  await workspace('engine');
  await page.getByTestId('engine-design').click();
  await page.getByTestId('engine-preset-muscle-v8').click();
  await page.getByTestId('engine-model-build').click();
  for (let i = 0; i < 300 && !(await hook('projectDoc')).powertrain.engine.ownMeshes?.length; i++) await page.waitForTimeout(100);
  await page.waitForTimeout(3000);
  await shot('dyno');
  await page.getByTestId('engine-sound-make').first().click();
  for (let i = 0; i < 1800 && !(await hook('projectDoc')).features.sound?.blends.length; i++) await page.waitForTimeout(100);
});
await attempt('sound', async () => {
  await workspace('sound');
  await view(FRONT);
  await shot('sound');
});
await attempt('moving', async () => {
  await workspace('moving');
  await page.getByTestId('moving-hinge-all').click();
  await page.waitForTimeout(800);
  await view(FRONT);
  await shot('hinge');
});
await attempt('systems', async () => {
  await workspace('systems');
  await page.getByTestId('toolbar-view-structure').click();
  await view([-0.9, 0.5, -1.2]);
  await shot('systems');
});
await attempt('testing', async () => {
  await workspace('testing');
  await view(FRONT);
  await shot('sandbox');
});
await attempt('configs', async () => {
  await workspace('modelling');
  await page.getByTestId('toggle-configs').click();
  await page.getByTestId('config-add').click();
  await page.getByTestId('config-name').fill('Sport');
  await shot('configs');
});
if (errors.length) console.log(errors.join('\n'));
console.log(`pictures in ${outDir}`);
await app.close();
