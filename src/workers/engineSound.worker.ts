/// <reference lib="webworker" />
/** Works out an engine's recordings off the UI thread: each takes a few seconds. */
import type { EngineDesign } from '@shared/powertrain/design';
import { record, type SoundJob } from '@shared/sound/engineVoice';
import { createWorkerLogger, installWorkerErrorHandlers } from './logBridge';

const logger = createWorkerLogger('worker:engineSound');
installWorkerErrorHandlers(logger);

self.addEventListener('message', (e: MessageEvent<{ id: number; design: EngineDesign; job: SoundJob }>) => {
  const { id, design, job } = e.data;
  try {
    const take = record(design, job);
    (self as unknown as Worker).postMessage({ id, take }, take ? [take.exhaust.buffer, take.intake.buffer] : []);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
});
