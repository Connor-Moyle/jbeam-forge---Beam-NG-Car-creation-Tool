import { create } from 'zustand';
import { DEFAULT_DESIGN, designName, type EngineDesign } from '@shared/powertrain/design';
import { isJbeamObject } from '@shared/jbeam/parse';
import { fieldKey, soundConfigs } from '@shared/powertrain/edits';
import { emptySound } from '@shared/project/schema';
import { blendRef, blendSlug } from '@shared/sound/blend';
import { firingOf, soundJobs, soundKey, type SoundJob, type SoundTake } from '@shared/sound/engineVoice';
import { projectStore } from '@renderer/app/stores/project';
import { useSetData } from '@renderer/suspension/commands';
import { useUiStore } from '@renderer/app/stores/ui';
import { isInGame } from '@renderer/diagnostics/inGame';
import { call } from '@renderer/diagnostics/ipc';
import { rlog } from '@renderer/diagnostics/logger';

/**
 * A designed engine's own sound: worked out from its design at a spread of revs, on and off the
 * throttle, saved beside the app's other made files, and set as the fitted engine's intake and
 * exhaust. The game then plays it as it plays its own recordings.
 */

const logger = rlog('engineSound');

/** How far along the making is; null when none is under way. */
export const useSoundMaking = create<{ done: number; total: number } | null>()(() => null);

async function takes(design: EngineDesign, jobs: readonly SoundJob[], step: () => void): Promise<SoundTake[]> {
  const out: SoundTake[] = [];
  // High revs last: they're the quickest, so the workers finish together.
  const queue = [...jobs].sort((a, b) => a.rpm - b.rpm);
  const workers = Math.min(queue.length, Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 2)));
  await Promise.all(
    Array.from({ length: workers }, async () => {
      const worker = new Worker(new URL('../../workers/engineSound.worker.ts', import.meta.url), { type: 'module' });
      try {
        for (let job = queue.shift(); job; job = queue.shift()) {
          const take = await new Promise<SoundTake | null>((resolve, reject) => {
            worker.onmessage = (e: MessageEvent<{ take?: SoundTake | null; error?: string; id?: number }>) => {
              if (e.data.id === undefined) return; // a log line
              if (e.data.error) reject(new Error(e.data.error));
              else resolve(e.data.take ?? null);
            };
            worker.onerror = (e) => reject(new Error(e.message || 'the sound worker stopped'));
            worker.postMessage({ id: 1, design, job });
          });
          if (take) out.push(take);
          step();
        }
      } finally {
        worker.terminate();
      }
    }),
  );
  return out.sort((a, b) => a.load - b.load || a.rpm - b.rpm);
}

/** Whether the fitted engine's own sound was made, and from the design as it is now. */
export function engineSoundState(): 'none' | 'current' | 'stale' {
  const doc = projectStore.getState().doc;
  const made = doc?.features.sound?.blends.find((b) => b.made);
  if (!made) return 'none';
  return made.made!.design === soundKey(doc?.powertrain.engine?.edits.design ?? DEFAULT_DESIGN) ? 'current' : 'stale';
}

/** Makes the fitted engine's sound from its design and puts it on. One undo step. */
export async function makeEngineSound(): Promise<boolean> {
  const status = useUiStore.getState().pushStatus;
  const doc = projectStore.getState().doc;
  const fitted = doc?.powertrain.engine;
  if (!doc || !fitted || useSoundMaking.getState()) return false;
  const design = fitted.edits.design ?? DEFAULT_DESIGN;
  if (isInGame()) {
    status('Making an engine’s sound takes the desktop app: make it there, then use Live or export the car.', 'warning', 8000);
    return false;
  }
  if (design.layout === 'electric') {
    status('An electric motor keeps the game’s sound: there’s no exhaust to work one out from.', 'info', 6000);
    return false;
  }
  const jobs = soundJobs(design);
  useSoundMaking.setState({ done: 0, total: jobs.length }, true);
  try {
    const began = performance.now();
    const got = await takes(design, jobs, () => useSoundMaking.setState((s) => s && { ...s, done: s.done + 1 }, true));
    const name = `sound_${Date.now().toString(36)}`;
    const files = got.flatMap((t) => (['exhaust', 'intake'] as const).map((voice) => ({ voice, rpm: t.rpm, load: t.load, name: `${name}_${voice}_${t.load ? 'on' : 'off'}_${String(t.rpm).padStart(5, '0')}.wav`, bytes: t[voice] })));
    const { dir } = await call('powertrain:writeSounds', { files: files.map(({ name: n, bytes }) => ({ name: n, bytes })) });
    await useSetData.getState().ensure([fitted.setId]);
    const parts = useSetData.getState().data[fitted.setId]?.parts;
    const now = projectStore.getState().doc;
    // The car was closed, or another engine fitted, while it was being made.
    if (now?.powertrain.engine?.sourceId !== fitted.sourceId) return false;
    projectStore.getState().execute({
      label: 'Make the engine’s sound',
      apply: (d) => {
        const e = d.powertrain.engine;
        if (!e) return;
        const sound = (d.features.sound ??= emptySound());
        for (const voice of ['exhaust', 'intake'] as const) {
          let blend = sound.blends.find((b) => b.made?.voice === voice);
          if (!blend) {
            const taken = new Set(sound.blends.map((b) => b.name));
            const base = blendSlug(`${designName(design)}_${voice}`);
            let free = base;
            for (let i = 2; taken.has(free); i++) free = `${base}_${i}`;
            sound.blends.push({ id: `snd_${crypto.randomUUID().slice(0, 8)}`, name: free, base: null, rpmScale: 1, samples: [] });
            blend = sound.blends.at(-1)!;
          }
          blend.made = { design: soundKey(design), voice };
          blend.samples = files.filter((f) => f.voice === voice).map((f) => ({ file: `${dir}/${f.name}`, rpm: f.rpm, load: f.load }));
          for (const c of soundConfigs(parts ?? {})) if ((c.section === 'soundConfigExhaust') === (voice === 'exhaust')) {
              (e.edits.texts ??= {})[c.key] = blendRef(blend.id);
              // The game's equaliser follows the engine's beat: this engine's, not the one underneath's.
              const section = parts?.[c.part]?.[c.section];
              if (isJbeamObject(section) && 'fundamentalFrequencyCylinderCount' in section) e.edits.fields[fieldKey(c.part, c.section, 'fundamentalFrequencyCylinderCount')] = firingOf(design).length;
            }
        }
      },
    });
    logger.info(`made the sound of a ${designName(design)}: ${files.length} recordings in ${Math.round(performance.now() - began)} ms`);
    status(`Made the engine’s own sound: ${designName(design)}, ${jobs.length / 2} recordings on the throttle and ${jobs.length / 2} off it.`, 'success', 6000);
    return true;
  } catch (err) {
    logger.error(`engine sound failed: ${err instanceof Error ? err.message : String(err)}`);
    status('The engine’s sound couldn’t be made; it keeps the one it had. Details are in the log.', 'danger', 8000);
    return false;
  } finally {
    useSoundMaking.setState(null, true);
  }
}
