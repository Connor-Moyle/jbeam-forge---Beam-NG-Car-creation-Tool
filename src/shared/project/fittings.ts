import type { Project } from './schema';

type Axle = Project['axles'][number];
type Fitted = NonNullable<Axle['fitted']> | NonNullable<Project['powertrain']['engine']>;

/** What fills one place on the car: the one fitted, then the others to choose. */
export function fittedGroups(doc: { axles?: Project['axles'] | undefined; powertrain?: Project['powertrain'] | undefined } | null | undefined): Fitted[][] {
  const pt = doc?.powertrain;
  const groups: (Fitted | null | undefined)[][] = [...(doc?.axles ?? []).map((a) => [a.fitted, ...(a.alternates ?? [])]), [pt?.engine, ...(pt?.alternates ?? [])], [pt?.gearbox, ...(pt?.gearboxes ?? [])]];
  return groups.map((g) => g.filter((x): x is Fitted => !!x));
}

/** Everything fitted from the game: each axle's suspensions, the engines and the gearboxes, the other choices of each included. */
export function allFitted(doc: { axles?: Project['axles'] | undefined; powertrain?: Project['powertrain'] | undefined } | null | undefined): Fitted[] {
  return fittedGroups(doc).flat();
}
