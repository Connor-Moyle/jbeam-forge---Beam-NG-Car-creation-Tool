/** Live tuning of the car being driven: each number is against what the car was built with. */
export interface Tune {
  /** Times the stock spring rate. */
  spring: number;
  /** Times the stock damping. */
  damper: number;
  /** Springs longer (+) or shorter (−), mm. */
  height: number;
  /** Times the stock engine torque. */
  power: number;
  /** Times the map's gravity. */
  gravity: number;
}

/** What of the car the tune took hold of. */
export interface TuneFound {
  springs?: number;
  dampers?: number;
  engine?: boolean;
  error?: string;
}

export const STOCK_TUNE: Tune = { spring: 1, damper: 1, height: 0, power: 1, gravity: 1 };

const times = (v: number) => `×${v.toFixed(2)}`;

export const TUNE_SLIDERS: { id: keyof Tune; label: string; min: number; max: number; step: number; format: (v: number) => string }[] = [
  { id: 'spring', label: 'Springs', min: 0.25, max: 4, step: 0.05, format: times },
  { id: 'damper', label: 'Dampers', min: 0, max: 4, step: 0.05, format: times },
  { id: 'height', label: 'Spring length', min: -100, max: 200, step: 5, format: (v) => `${v > 0 ? '+' : ''}${v} mm` },
  { id: 'power', label: 'Engine torque', min: 0.25, max: 5, step: 0.05, format: times },
  { id: 'gravity', label: 'Gravity', min: 0, max: 2, step: 0.05, format: times },
];

/** What to say about a tune that found less of the car than it has sliders for. */
export function tuneNote(found: TuneFound | undefined): string | null {
  if (!found) return null;
  if (found.error) return found.error;
  const missing = [!found.springs && 'springs', !found.dampers && 'dampers', !found.engine && 'engine'].filter(Boolean) as string[];
  return missing.length ? `Nothing in this car can be told to be its ${missing.join(' or its ')}, so ${missing.length > 1 ? 'those sliders do' : 'that slider does'} nothing.` : null;
}
