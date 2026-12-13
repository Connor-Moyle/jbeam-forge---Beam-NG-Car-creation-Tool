import { z } from 'zod';
import type { JbeamValue } from '../jbeam/parse';

/**
 * Anything else the game's jbeam has (fork, v30): powertrain devices, controllers, air tanks,
 * thrusters, rotators, torsion bars, rails… A system is one or more whole sections written into a
 * part's file, kept as the game has them, so whatever a section can say can be edited here.
 */
export const SECTION_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

const Value: z.ZodType<JbeamValue> = z.lazy(() => z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(Value), z.record(z.string(), Value)]));

export const SystemSchema = z.object({
  id: z.string().min(1),
  /** The part whose file carries it. */
  partId: z.string().min(1),
  label: z.string().min(1).max(80),
  /** Off = kept in the project, left out of the car. */
  off: z.boolean().optional(),
  /** Takes the place of the fitted sets' devices and sections of the same names; otherwise it adds to the car. */
  replaces: z.boolean().optional(),
  /** Powertrain devices and energy stores of the fitted engine, gearbox or suspensions this takes out, by name. */
  remove: z.array(z.string().min(1)).optional(),
  /** Section name → what's in it, as the jbeam writes it (a table starts with its header row). */
  sections: z.record(z.string().regex(SECTION_NAME), Value),
});

export type System = z.infer<typeof SystemSchema>;
