/**
 * The desktop app and a running game, on the same car: the app leaves a request in the game's
 * settings folder and JBeam Forge inside the game answers in a file beside it. Nothing goes over
 * a network, and the game does nothing while no request is being kept alive.
 */

/** In the game's user folder. */
export const LIVE_FOLDER = 'settings/jbeamForge/live';
/** A request older than this (seconds) is from an app that's gone: the game leaves it alone. */
export const LIVE_STALE_S = 15;

/** What the app may ask of the game: the car and its tests, never files or the interface. */
export const LIVE_CHANNELS = [
  'live:level',
  'mods:refresh',
  'vehicle:spawn',
  'vehicle:model',
  'vehicle:telemetry',
  'vehicle:checks',
  'vehicle:checksStatus',
  'vehicle:tune',
  'vehicle:tuned',
  'vehicle:measure',
  'vehicle:measureStatus',
  'world:car',
] as const;
export type LiveChannel = (typeof LIVE_CHANNELS)[number];

/** Maps worth testing a car on, the flat one first. */
export const LIVE_LEVELS = [
  { value: 'smallgrid', label: 'Flat grid' },
  { value: 'gridmap_v2', label: 'Gridmap' },
  { value: 'autotest', label: 'Test track' },
  { value: 'johnson_valley', label: 'Off-road desert' },
] as const;
export type LiveLevel = (typeof LIVE_LEVELS)[number]['value'];

export interface LiveAsk {
  /** When the app last wrote this, seconds since 1970. */
  alive: number;
  id: number;
  channel?: LiveChannel;
  /** The request, as JSON text. */
  req?: string;
}

/** What the game last said. */
export interface LiveSaid {
  at: number;
  /** The map it's on; none at the main menu. */
  level?: string;
  model?: string;
  /** The answer to request `id`: {ok, value} or {ok, error} as JSON text. */
  id?: number;
  reply?: string;
}

export interface LiveStatus {
  /** BeamNG.drive is running. */
  running: boolean;
  /** JBeam Forge inside it answers. */
  connected: boolean;
  level: string | null;
  model: string | null;
}

/** The game's file, or null when it can't be read (being written, or not ours). */
export function readSaid(text: string): LiveSaid | null {
  try {
    const s = JSON.parse(text) as LiveSaid;
    return typeof s.at === 'number' ? s : null;
  } catch {
    return null;
  }
}
