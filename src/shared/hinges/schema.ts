import { z } from 'zod';

/**
 * Hinged parts (Phase 9): doors, hood, trunk, tailgate, fuel door. Modelled on
 * how the stock vehicles do it (studied on the Sunburst's front doors):
 *   - two hinge nodes on the axis, each braced rigidly to the body by
 *     breakable beams (one break group per hinge);
 *   - a |BOUNDED limiter beam from the far edge to the body whose long bound
 *     sets how far it opens;
 *   - a latch: an advancedCouplerControl auto-coupling a body node to a
 *     door node, opened by the game's own input action (door_FL, trunk…);
 *   - |SUPPORT seal beams so the closed part rests against the body, and a
 *     slightly precompressed support that pops it open when unlatched;
 *   - on lids, a gas strut each side (struts.ts) that keeps it up;
 *   - handles: triggers2 boxes wired to the same action.
 */

const Vec3 = z.tuple([z.number(), z.number(), z.number()]);

export const LatchSaidSchema = z.object({
  attachSoundEvent: z.string().max(200).optional(),
  detachSoundEvent: z.string().max(200).optional(),
  breakSoundEvent: z.string().max(200).optional(),
  attachSoundVolume: z.number().nonnegative().optional(),
  detachSoundVolume: z.number().nonnegative().optional(),
  /** Metres and metres a second: autoCouplingRadius, autoCouplingLockRadius, autoCouplingSpeed, couplingStartRadius. */
  reach: z.tuple([z.number().nonnegative(), z.number().nonnegative(), z.number().nonnegative(), z.number().nonnegative()]).optional(),
  /** Where else it holds at the same time: a sunroof's other side (the car's node, then the part's). */
  pairs: z.array(z.object({ nodes: z.tuple([z.string(), z.string()]), strength: z.number().nonnegative(), force: z.tuple([z.string(), z.string()]).optional() })).max(64).optional(),
  /** The node the game lists first: the catch is tried from that one (the Percheron's steering column never locked again from the other). */
  first: z.string().optional(),
  /** Between which two nodes the game pushes it open and pulls it shut (absent = the latch's own). */
  force: z.tuple([z.string(), z.string()]).optional(),
  /** It's only pushed open when these other latches are let go ("detached", "broken"): a hood in two halves waits for its other side. */
  openWhen: z.array(z.object({ latch: z.string().max(100), states: z.array(z.string().max(30)).max(8) })).max(16).optional(),
});
export type LatchSaid = z.infer<typeof LatchSaidSchema>;

export const HingeSchema = z.object({
  id: z.string().min(1),
  partId: z.string().min(1),
  /** Hinge line, BeamNG space. */
  axis: z.tuple([Vec3, Vec3]),
  /** How far it opens, degrees. */
  openAngle: z.number().min(5).max(180),
  /** Which way it swings: +1 / −1 around the axis (a → b, right-hand rule). */
  direction: z.union([z.literal(1), z.literal(-1)]),
  /** Where the latch is (on the part's closing edge); null = no latch (always free to swing). */
  latch: Vec3.nullable(),
  /** Clickable handles that open it (outside and inside the car). */
  handles: z.array(z.object({ pos: Vec3, inside: z.boolean() })),
  /** The game's input action that opens it (door_FL, trunk, tailgate, hoodRelease…). */
  action: z.string().min(1),
  /** Hinge beams: spring (N/m), damping, and the force that tears the hinge off (N). */
  stiffness: z.number().positive(),
  damping: z.number().nonnegative(),
  strength: z.number().positive(),
  /** Latch holding force (N): a big enough hit pops it. */
  latchStrength: z.number().positive(),
  /** Shutting it latches it again. */
  autoLatch: z.boolean(),
  /** Nudge it open when unlatched. */
  popOpen: z.boolean(),
  /** The stop at full open: spring (N/m) and damping (fork, v29; absent = stock 10,000 / 2,500). */
  stopSpring: z.number().nonnegative().optional(),
  stopDamp: z.number().nonnegative().optional(),
  /** Pop-open spring (N/m; absent = stock 10,000). */
  popForce: z.number().nonnegative().optional(),
  /** Lids only: gas struts keep it up once open (absent = yes). */
  holdOpen: z.boolean().optional(),
  /** A car opened from the game: its own latch nodes, the car's and the part's (absent = the ones Generate made). */
  latchNodes: z.tuple([z.string(), z.string()]).optional(),
  /** A car opened from the game: what its catch is called there, when it isn't the usual (the car's own buttons and clicks ask for it by name). */
  coupler: z.string().regex(/^(?=.*[A-Za-z])[A-Za-z0-9_]+$/).optional(),
  /** On a car opened from the game: its latch's own sounds, and how close it has to be to catch. */
  said: LatchSaidSchema.optional(),
  /** Any more latches it has, each let go on its own (a hood's catch, after its lock): the game's controller and what opens and shuts it. */
  moreLatches: z.array(z.object({ said: LatchSaidSchema.optional(), name: z.string().regex(/^(?=.*[A-Za-z])[A-Za-z0-9_]+$/), nodes: z.tuple([z.string(), z.string()]), strength: z.number().nonnegative(), push: z.tuple([z.number().nonnegative(), z.number().nonnegative(), z.number().nonnegative(), z.number().nonnegative()]) })).optional(),
  /** And how the game pushes it open and pulls it shut: newtons and seconds, then newtons and seconds (absent = worked out from its weight). */
  push: z.tuple([z.number().nonnegative(), z.number().nonnegative(), z.number().nonnegative(), z.number().nonnegative()]).optional(),
});

export type Hinge = z.infer<typeof HingeSchema>;
export type Vec3 = [number, number, number];

/** Stock-derived defaults (Sunburst front door). */
export const HINGE_DEFAULTS = { stiffness: 1_201_000, damping: 70, strength: 78_000, latchStrength: 35_000, autoLatch: true, popOpen: true } as const;

/** Game input action + coupler name per hinged part. The action opens the coupler named after it. */
export function hingeAction(taxonomyId: string, position: string | null): { action: string; coupler: string } {
  if (taxonomyId === 'door' || taxonomyId === 'sliding_door') {
    const action = position ? `door_${position}` : 'door_L';
    return { action, coupler: `${action}_coupler` };
  }
  if (taxonomyId === 'hood') return { action: 'hoodRelease', coupler: 'hoodLatchCoupler' };
  if (taxonomyId === 'trunk') return { action: 'trunk', coupler: 'trunkCoupler' };
  if (taxonomyId === 'tailgate') return { action: 'tailgate', coupler: 'tailgateCoupler' };
  return { action: `${taxonomyId}${position ? `_${position}` : ''}`, coupler: `${taxonomyId}${position ? `_${position}` : ''}_coupler` };
}

export function couplerFor(action: string): string {
  if (action === 'hoodRelease') return 'hoodLatchCoupler';
  if (action === 'trunk' || action === 'tailgate') return `${action}Coupler`;
  return `${action}_coupler`;
}

/** The catch a hinge has: the game's own name for it, or the one that goes with its action. */
export function couplerOf(hinge: Pick<Hinge, 'action' | 'coupler'>): string {
  return hinge.coupler ?? couplerFor(hinge.action);
}

/**
 * A game car's catch, as a hinge here opens it: with the game's usual ones by the key every car has, with one of its own
 * (the 1930s cars' two hood sides, the Wendover's) by that name. Named alike, only one of the two sides was caught.
 */
export function openingOf(latch: string, action: string): { action: string; coupler?: string } {
  if (latch === couplerFor(action) || (action.startsWith('door_') && /^door_[LR]_coupler$/.test(latch)) || !/^(?=.*[A-Za-z])[A-Za-z0-9_]+$/.test(latch)) return { action };
  const usual = [...GAME_OPENINGS].find((a) => couplerFor(a) === latch);
  return usual ? { action: usual } : { action: latch, coupler: latch };
}

/** The opening actions every car in the game has, each on the coupler `couplerFor` gives it. */
const GAME_OPENINGS: ReadonlySet<string> = new Set(['door_L', 'door_R', 'door_FL', 'door_FR', 'door_RL', 'door_RR', 'hoodRelease', 'trunk', 'tailgate']);

/** The ones a car has to bring itself (a fuel door, a name of your own): without it a click or a key does nothing. */
export function ownOpenings(hinges: readonly Pick<Hinge, 'action' | 'coupler'>[]): { action: string; coupler: string }[] {
  return [...new Map(hinges.map((h) => [h.action, couplerOf(h)]))].filter(([a]) => a && !GAME_OPENINGS.has(a)).map(([action, coupler]) => ({ action, coupler }));
}

/** Default opening angle per kind (degrees). */
export function defaultOpenAngle(taxonomyId: string): number {
  return { door: 70, sliding_door: 70, hood: 70, trunk: 80, tailgate: 85, fuel_door: 90 }[taxonomyId] ?? 70;
}
