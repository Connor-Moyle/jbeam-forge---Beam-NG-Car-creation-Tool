import type { PartProxy } from '../project/schema';

/**
 * Aerodynamics per part (fork): the game works air out from each collision triangle's dragCoef
 * (how much air it pushes against) and, on faces looking up, liftCoef and stallAngle (a wing's
 * downforce, until the air stalls). Automatic gives a kind its usual values (wings, spoilers,
 * splitters and lips catch air; other parts the game's default drag); Custom sets them; None
 * writes no aero for the part.
 */

export interface AeroValues {
  /** liftCoef on faces looking up (downforce: higher is more). */
  lift: number;
  /** stallAngle (radians-ish, the game's value): where the air lets go. */
  stall: number;
  /** dragCoef on every triangle. */
  drag: number;
}

export const AERO_MODES = ['auto', 'custom', 'none'] as const;
export type AeroMode = (typeof AERO_MODES)[number];

/** The game's values for the parts that catch air (measured from its cars' wings and spoilers). */
export const AUTO_AERO: Readonly<Record<string, AeroValues>> = {
  wing: { lift: 70, stall: 0.24, drag: 44 },
  spoiler: { lift: 15, stall: 0.3, drag: 11 },
  splitter: { lift: 20, stall: 0.3, drag: 20 },
  lip: { lift: 10, stall: 0.3, drag: 15 },
  diffuser: { lift: 15, stall: 0.3, drag: 12 },
};

/** Ready-made sets for Custom. */
export const AERO_PRESETS: { id: string; label: string; values: AeroValues }[] = [
  { id: 'race-wing', label: 'Race wing (lots of downforce)', values: { lift: 90, stall: 0.22, drag: 55 } },
  { id: 'wing', label: 'Road wing', values: AUTO_AERO.wing! },
  { id: 'ducktail', label: 'Ducktail / lip spoiler', values: { lift: 20, stall: 0.3, drag: 14 } },
  { id: 'splitter', label: 'Front splitter', values: AUTO_AERO.splitter! },
  { id: 'smooth', label: 'Smooth panel (little drag)', values: { lift: 0, stall: 0.3, drag: 5 } },
];

/** What a part writes: its values, or null for none (Automatic on a kind that doesn't catch air, or on a panel from the game: `asInGame`, it says its own). */
export function partAero(taxonomyId: string, settings: Pick<PartProxy, 'aero'> | undefined, asInGame = false): AeroValues | null {
  const a = settings?.aero;
  if (!a || a.mode === 'auto') return asInGame ? null : AUTO_AERO[taxonomyId] ?? null;
  if (a.mode === 'none') return null;
  return { lift: a.lift, stall: a.stall, drag: a.drag };
}
