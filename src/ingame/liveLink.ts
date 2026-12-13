import { create } from 'zustand';
import { call } from '@renderer/diagnostics/ipc';
import { useUiStore } from '@renderer/app/stores/ui';
import type { CheckResult } from '@shared/ingame/checks';
import type { LiveChannel, LiveLevel, LiveStatus } from '@shared/ingame/live';
import type { Tune, TuneFound } from '@shared/ingame/tune';

/**
 * The desktop app working with a running game: the same car, put there, tuned and tested from
 * here. What the in-game version asks of the game directly goes through the main process instead.
 */

interface LiveLinkState extends LiveStatus {
  /** Linked, or on the way there. */
  on: boolean;
  /** What is being waited for, in words. */
  waiting: string | null;
  map: LiveLevel;
  setMap: (map: LiveLevel) => void;
}

const OFF = { running: false, connected: false, level: null, model: null };

export const useLiveLink = create<LiveLinkState>((set) => ({ ...OFF, on: false, waiting: null, map: 'smallgrid', setMap: (map) => set({ map }) }));

const ask = <T>(channel: LiveChannel, req?: unknown) => call('live:call', { channel, req }) as Promise<T>;

/** The running game, answering what the in-game panels ask. */
export const linkedGame = {
  telemetry: () => ask<unknown>('vehicle:telemetry'),
  model: () => ask<string | null>('vehicle:model'),
  car: () => ask<{ id: number; model: string; config: string } | null>('world:car'),
  checksStatus: () => ask<{ stage: string; checks: Record<string, CheckResult> } | null>('vehicle:checksStatus'),
  checks: (wait = 0, only: string[] = []) => ask<unknown>('vehicle:checks', { wait, only }),
  tune: (set: Tune) => ask<void>('vehicle:tune', set),
  tuned: () => ask<{ set: Tune; found?: TuneFound } | null>('vehicle:tuned'),
  measure: (model: string, config?: string) => ask<unknown>('vehicle:measure', { model, ...(config ? { config } : {}) }),
  spawn: async (model: string, config?: string) => {
    // The mod's files were just written from outside the game.
    await ask('mods:refresh');
    await ask<void>('vehicle:spawn', { model, ...(config ? { config } : {}) });
  },
  // Nothing of ours is open over the game.
  close: () => Promise.resolve(),
  draw: () => Promise.resolve(),
};

let timer: ReturnType<typeof setInterval> | undefined;

async function look(): Promise<LiveStatus> {
  const s = await call('live:status', undefined).catch(() => OFF);
  if (useLiveLink.getState().on) useLiveLink.setState(s);
  return s;
}

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

async function until(what: string, ok: (s: LiveStatus) => boolean, ms: number): Promise<void> {
  useLiveLink.setState({ waiting: what });
  const end = Date.now() + ms;
  let gone = 0;
  while (Date.now() < end) {
    if (!useLiveLink.getState().on) throw new Error('Stopped.');
    const s = await look();
    if (ok(s)) return;
    // Started, then closed by the player (or crashed): no use waiting. Starting takes a few seconds to show.
    gone = s.running ? 0 : gone + 1;
    if (gone > 15) throw new Error('BeamNG.drive closed.');
    await pause(1000);
  }
  throw new Error('BeamNG.drive didn’t get there in time. If JBeam Forge is switched off in its mod manager, switch it on and try again.');
}

/** Start the game (or join the one that's running) and have it on the chosen map, with a car there. */
export async function linkGame(): Promise<boolean> {
  const ui = useUiStore.getState();
  const { map } = useLiveLink.getState();
  useLiveLink.setState({ on: true, waiting: 'Starting BeamNG.drive…' });
  try {
    await call('live:start', undefined);
    await until('Waiting for BeamNG.drive to start…', (s) => s.connected, 300_000);
    if (useLiveLink.getState().level !== map) await ask('live:level', { level: map });
    await until('Loading the map…', (s) => s.connected && s.level === map && !!s.model, 300_000);
    clearInterval(timer);
    timer = setInterval(() => void look(), 1500);
    useLiveLink.setState({ waiting: null });
    return true;
  } catch (err) {
    const stopped = !useLiveLink.getState().on;
    await unlinkGame();
    if (!stopped) ui.pushStatus(err instanceof Error ? err.message : String(err), 'danger', 12000);
    return false;
  }
}

/** Leave the game to itself: it keeps running. */
export async function unlinkGame(): Promise<void> {
  clearInterval(timer);
  useLiveLink.setState({ ...OFF, on: false, waiting: null });
  await call('live:stop', undefined).catch(() => undefined);
}
