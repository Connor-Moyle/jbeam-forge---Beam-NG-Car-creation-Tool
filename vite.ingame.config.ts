import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import pkg from './package.json';

/**
 * JBeam Forge inside BeamNG.drive: the same screens as the desktop app, built as one ES module
 * (forge.mjs + forge.css) for the game's UI to load (ingame/mod/ui/ui-vue/mods/jbeamForge).
 * `npm run build:ingame` builds it and assembles the mod.
 */
/**
 * licenses.txt beside forge.mjs: the licence of every package the build took code from (MIT and the
 * like ask for their notice to go with every copy), and Engine Simulator's, whose sound model is
 * ported in src/shared/sound. The workers are built first, into the same list.
 */
const used = new Set<string>();
const collect = (): Plugin => ({
  name: 'jbf-collect-licences',
  moduleParsed(info) {
    const m = /[\\/]node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)/.exec(info.id);
    if (m?.[1]) used.add(m[1].replace(/\\/g, '/'));
  },
});
const licences = (): Plugin => ({
  ...collect(),
  name: 'jbf-licences',
  generateBundle() {
    const notice = (dir: string) => {
      const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f));
      return file ? readFileSync(join(dir, file), 'utf8').trim() : null;
    };
    const parts = [...used].sort().flatMap((name) => {
      const dir = resolve(__dirname, 'node_modules', name);
      if (!existsSync(join(dir, 'package.json'))) return [];
      const { version, license } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { version?: string; license?: string };
      return [`${name} ${version ?? ''} (${license ?? 'see its package'})\n\n${notice(dir) ?? `Licensed under ${license ?? 'its own terms'}.`}`];
    });
    parts.unshift(`Engine Simulator (ported to JavaScript for the engine sounds; https://github.com/ange-yaghi/engine-sim)\n\n${readFileSync(resolve(__dirname, 'third_party/engine-sim/LICENSE'), 'utf8').trim()}`);
    this.emitFile({ type: 'asset', fileName: 'licenses.txt', source: `JBeam Forge uses the following software. Their licences:\n\n${parts.join('\n\n' + '-'.repeat(72) + '\n\n')}\n` });
  },
});

export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
      '@renderer': resolve(__dirname, 'src/renderer'),
      '@ingame': resolve(__dirname, 'src/ingame'),
      '@workers': resolve(__dirname, 'src/workers'),
    },
  },
  plugins: [react(), licences()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version), 'process.env.NODE_ENV': JSON.stringify('production') },
  worker: { format: 'es', plugins: () => [collect()] },
  build: {
    outDir: resolve(__dirname, 'out', 'ingame'),
    emptyOutDir: true,
    target: 'chrome110',
    cssCodeSplit: false,
    lib: {
      entry: resolve(__dirname, 'src/ingame/entry.tsx'),
      formats: ['es'],
      fileName: () => 'forge.mjs',
      cssFileName: 'forge',
    },
    rollupOptions: { output: { inlineDynamicImports: false } },
  },
});
