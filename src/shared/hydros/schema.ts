import { z } from 'zod';

/**
 * Hydraulic rams (fork): a beam between two nodes whose length the game drives from an electrics
 * value, written as the jbeam's `hydros` section (the game's steering racks, tipper beds, loader
 * arms and tailgate struts work this way). Input -1…1 moves it between its shortest and longest.
 */
export const HydroSchema = z.object({
  id: z.string().min(1),
  /** The part whose jbeam carries it (the part of its first node). */
  partId: z.string().min(1),
  label: z.string().min(1).max(80),
  id1: z.string().min(1),
  id2: z.string().min(1),
  /** The electrics value that drives it (steering_input, throttle_input, or a script's output). */
  input: z.string().min(1).max(80),
  /** Input × this (negative turns it the other way). */
  inputFactor: z.number().min(-10).max(10),
  /** How fast it retracts / extends, in its length per second. */
  inRate: z.number().min(0.01).max(20),
  outRate: z.number().min(0.01).max(20),
  /** Shortest and longest, as a share of its length as built (0.5 = half). */
  inLimit: z.number().min(0.05).max(1),
  outLimit: z.number().min(1).max(5),
  /** The ram's beam: spring (N/m), damping, and the force that breaks it (N). */
  spring: z.number().positive(),
  damp: z.number().nonnegative(),
  strength: z.number().positive(),
});

export type Hydro = z.infer<typeof HydroSchema>;

/** The game's own values the inputs come from: what a ram can follow without a script. */
export const HYDRO_INPUTS: { value: string; label: string }[] = [
  { value: 'steering_input', label: 'Steering (−1 left … 1 right)' },
  { value: 'throttle_input', label: 'Throttle pedal (0 … 1)' },
  { value: 'brake_input', label: 'Brake pedal (0 … 1)' },
  { value: 'clutch_input', label: 'Clutch pedal (0 … 1)' },
  { value: 'parkingbrake_input', label: 'Handbrake (0 … 1)' },
];

/** Ready-made rams, from the game's own hydros. */
export const HYDRO_PRESETS = [
  { id: 'steering', label: 'Steering ram', input: 'steering_input', inputFactor: 1, inRate: 1.5, outRate: 1.5, inLimit: 0.9, outLimit: 1.1, spring: 3_001_000, damp: 1_000, strength: 400_000 },
  { id: 'tipper', label: 'Tipper bed ram', input: '', inputFactor: 1, inRate: 0.12, outRate: 0.12, inLimit: 0.95, outLimit: 2.4, spring: 8_001_000, damp: 4_000, strength: 2_000_000 },
  { id: 'loader', label: 'Loader / crane arm', input: '', inputFactor: 1, inRate: 0.3, outRate: 0.3, inLimit: 0.7, outLimit: 1.6, spring: 6_001_000, damp: 3_000, strength: 1_500_000 },
  { id: 'strut', label: 'Light strut (hatch, wing)', input: '', inputFactor: 1, inRate: 0.6, outRate: 0.6, inLimit: 0.6, outLimit: 1.5, spring: 501_000, damp: 200, strength: 60_000 },
] as const;

export const HYDRO_DEFAULTS = { inputFactor: 1, inRate: 0.3, outRate: 0.3, inLimit: 0.7, outLimit: 1.5, spring: 3_001_000, damp: 1_500, strength: 600_000 } as const;
