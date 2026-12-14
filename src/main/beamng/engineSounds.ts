import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { AUDIO, BLEND, blendSamples, hornsOf, sortHorns, type Horn, type SoundSample } from '@shared/sound/gameSounds';
import { withZip } from './zip';

/**
 * The game's engine sounds: every sound blend (art/sound/blends/<name>.sfxBlend2D.json)
 * in the install's zips. An engine's soundConfig / soundConfigExhaust names one
 * as its `sampleName`, and the blend lists the recorded samples by rpm and
 * load, which the app can play back for a rev preview.
 */

export interface EngineSound {
  /** What `sampleName` takes. */
  name: string;
  /** Zip holding the blend. */
  zip: string;
  entry: string;
}

async function zipsOf(installDir: string): Promise<string[]> {
  const out: string[] = [];
  for (const dir of [join(installDir, 'content'), join(installDir, 'content', 'vehicles')]) {
    try {
      for (const f of await readdir(dir)) if (f.toLowerCase().endsWith('.zip')) out.push(join(dir, f));
    } catch {
      // not there in this install
    }
  }
  return out;
}

const cache = new Map<string, { sig: string; list: EngineSound[] }>();

export async function scanEngineSounds(installDir: string): Promise<EngineSound[]> {
  const zips = await zipsOf(installDir);
  const sig = (await Promise.all(zips.map(async (z) => `${z}:${(await stat(z)).mtimeMs}`))).join('|');
  const hit = cache.get(installDir);
  if (hit?.sig === sig) return hit.list;
  const seen = new Map<string, EngineSound>();
  for (const zip of zips) {
    try {
      await withZip(zip, async (z) => {
        for (const e of await z.entries()) {
          const m = BLEND.exec(e.name);
          if (m && !seen.has(m[1]!)) seen.set(m[1]!, { name: m[1]!, zip, entry: e.name });
        }
      });
    } catch {
      // unreadable zip: skip
    }
  }
  const list = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  cache.set(installDir, { sig, list });
  return list;
}

/** A blend's samples (empty when it can't be read). */
export async function engineSoundSamples(installDir: string, name: string): Promise<SoundSample[]> {
  const found = (await scanEngineSounds(installDir)).find((s) => s.name === name);
  if (!found) return [];
  try {
    return await withZip(found.zip, async (z) => blendSamples(await z.readText(found.entry, 4 * 1024 * 1024)));
  } catch {
    return [];
  }
}

/** One sample's bytes, from whichever zip holds it (null when none does). */
export async function readSoundFile(installDir: string, path: string): Promise<Uint8Array | null> {
  if (!AUDIO.test(path) || path.includes('..')) return null;
  const want = path.replace(/^\/+/, '').toLowerCase();
  for (const zip of await zipsOf(installDir)) {
    try {
      const bytes = await withZip(zip, async (z) => {
        const e = (await z.entries()).find((x) => x.name.toLowerCase() === want);
        return e ? z.readBuffer(e.name, 32 * 1024 * 1024) : null;
      });
      if (bytes) return new Uint8Array(bytes);
    } catch {
      // next zip
    }
  }
  return null;
}

/** The game's horns: every soundscape_horn part in the install's vehicles/common zip. */
export async function scanHorns(installDir: string): Promise<Horn[]> {
  const out: Horn[] = [];
  for (const zip of await zipsOf(installDir)) {
    if (!zip.toLowerCase().endsWith('common.zip')) continue;
    // An unreadable zip throws: the caller says so in the log.
    await withZip(zip, async (z) => {
      for (const e of await z.entries()) {
        if (!/vehicles\/common\/sounds\/[^/]+\.jbeam$/i.test(e.name)) continue;
        out.push(...hornsOf(await z.readText(e.name, 4 * 1024 * 1024)));
      }
    });
  }
  return sortHorns(out);
}
