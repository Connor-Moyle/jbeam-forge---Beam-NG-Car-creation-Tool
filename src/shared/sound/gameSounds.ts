import { gameText } from '../beamng/gameText';
import { isJbeamObject, parseJbeam, type JbeamValue } from '../jbeam/parse';

/** Reading the game's engine sounds and horns: from its zips on the desktop, from its own file system in the game. */

/** A sound blend's file; its name is what an engine's `sampleName` takes. */
export const BLEND = /(?:^|\/)art\/sound\/blends\/([^/]+)\.sfxBlend2D\.json$/i;
export const AUDIO = /\.(ogg|wav|flac)$/i;

export interface SoundSample {
  /** Path in the game's file system ("art/sound/…ogg"). */
  path: string;
  rpm: number;
  /** 0 = off load, 1 = on load (when the blend says). */
  load: number;
}

/**
 * The samples a blend plays, by rpm and load. Blends list them as rows or
 * objects holding a file path and its rpm (and sometimes a load); anything
 * shaped like that is taken, so small format changes don't break it.
 */
export function blendSamples(text: string): SoundSample[] {
  const { value } = parseJbeam(text);
  const out: SoundSample[] = [];
  const visit = (v: JbeamValue | undefined, depth: number) => {
    if (depth > 8 || v === undefined || v === null) return;
    if (Array.isArray(v)) {
      const path = v.find((c): c is string => typeof c === 'string' && AUDIO.test(c));
      const nums = v.filter((c): c is number => typeof c === 'number');
      const rpm = nums.find((n) => n >= 200 && n <= 25000);
      if (path && rpm !== undefined) {
        const load = nums.find((n) => n >= 0 && n <= 1 && n !== rpm);
        out.push({ path, rpm, load: load ?? 1 });
        return;
      }
      for (const c of v) visit(c, depth + 1);
      return;
    }
    if (isJbeamObject(v)) {
      const path = Object.values(v).find((c): c is string => typeof c === 'string' && AUDIO.test(c));
      const rpm = typeof v.rpm === 'number' ? v.rpm : typeof v.RPM === 'number' ? v.RPM : undefined;
      if (path && rpm !== undefined) {
        const load = typeof v.load === 'number' ? v.load : 1;
        out.push({ path, rpm, load });
        return;
      }
      for (const c of Object.values(v)) visit(c, depth + 1);
    }
  };
  visit(value, 0);
  return out.sort((a, b) => a.load - b.load || a.rpm - b.rpm);
}

export interface Horn {
  /** The part name (soundscape_horn_12). */
  part: string;
  /** Its name in the parts menu ("Horn 12 (1988 Pessima)"). */
  label: string;
}

/** The horns a game jbeam file holds. */
export function hornsOf(text: string): Horn[] {
  const { value } = parseJbeam(text);
  if (!isJbeamObject(value)) return [];
  return Object.entries(value).flatMap(([part, body]) => {
    if (!/^soundscape_horn_\d+$/.test(part) || !isJbeamObject(body)) return [];
    const info = body.information;
    return [{ part, label: (isJbeamObject(info) && gameText(info.name)) || part }];
  });
}

export const sortHorns = (horns: readonly Horn[]): Horn[] => [...horns].sort((a, b) => Number(a.part.slice(16)) - Number(b.part.slice(16)));
