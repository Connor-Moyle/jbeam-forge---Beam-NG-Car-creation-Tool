import type { Project, RowOptions, StructNode } from '../project/schema';

/**
 * Couplers (fork): two nodes the game locks together, as it hangs a semi's tail lights on its frame,
 * a trailer on its hitch. The jbeam keeps one as a tag on the node that's held and the same tag, with
 * its strength and reach, on the node that grabs it; so does the project, so a car's own are here too.
 */
export const COUPLER_KEYS = ['couplerTag', 'couplerStrength', 'couplerRadius', 'couplerStartRadius', 'couplerLockRadius', 'couplerLatchSpeed', 'couplerLock', 'couplerWeld', 'couplerTargets'] as const;

/** locked: for good, until it breaks. welded: the same, and no key or script undoes it. free: coupled and let go with the game's coupler key. */
export type CouplerKind = 'locked' | 'welded' | 'free';

export interface Coupler {
  /** The node that grabs: what identifies the coupler. */
  node: string;
  tag: string;
  /** The car's own nodes it can grab; none = another vehicle's (a hitch). */
  holds: string[];
  kind: CouplerKind;
  /** N; null = never lets go. */
  strength: number | null;
  /** How close the other node must be when it couples in play (m). */
  radius: number;
  /** The same, as the car spawns; null = not coupled from the start. */
  startRadius: number | null;
  lockRadius: number;
  /** How fast it pulls the two together (m/s). */
  latchSpeed: number;
  /** Let go with the beams of this group. */
  breakGroup: string;
}

type Doc = Pick<Project, 'nodes'>;

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

export function couplersOf(doc: Doc): Coupler[] {
  const tagged = new Map<string, string[]>();
  for (const n of doc.nodes) if (typeof n.options?.tag === 'string' && n.options.tag) tagged.set(n.options.tag, [...(tagged.get(n.options.tag) ?? []), n.id]);
  return doc.nodes.flatMap((n): Coupler[] => {
    const o = n.options;
    if (typeof o?.couplerTag !== 'string' || !o.couplerTag) return [];
    return [{
      node: n.id, tag: o.couplerTag, holds: (tagged.get(o.couplerTag) ?? []).filter((id) => id !== n.id),
      kind: o.couplerWeld === true ? 'welded' : o.couplerLock === true ? 'locked' : 'free',
      strength: o.couplerStrength === 'FLT_MAX' ? null : num(o.couplerStrength, 1_000_000),
      radius: num(o.couplerRadius, 0.2), startRadius: typeof o.couplerStartRadius === 'number' ? o.couplerStartRadius : null,
      lockRadius: num(o.couplerLockRadius, 0.025), latchSpeed: num(o.couplerLatchSpeed, 0.3), breakGroup: typeof o.breakGroup === 'string' ? o.breakGroup : '',
    }];
  });
}

/** Nodes with a tag nothing on the car grabs: what another vehicle couples to (a tow ball, a kingpin). */
export function openTags(doc: Doc): { node: string; tag: string }[] {
  const grabbed = new Set(doc.nodes.map((n) => n.options?.couplerTag).filter(Boolean));
  return doc.nodes.flatMap((n) => (typeof n.options?.tag === 'string' && n.options.tag && !grabbed.has(n.options.tag) ? [{ node: n.id, tag: n.options.tag }] : []));
}

function put(n: StructNode, patch: Record<string, RowOptions[string] | undefined>): void {
  const next: RowOptions = { ...n.options };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete next[k];
    else next[k] = v;
  }
  if (Object.keys(next).length) n.options = next;
  else delete n.options;
}

const node = (doc: Doc, id: string) => doc.nodes.find((n) => n.id === id);

export function freeTag(doc: Doc, wanted = 'coupler'): string {
  const taken = new Set(doc.nodes.flatMap((n) => [n.options?.tag, n.options?.couplerTag]));
  const base = wanted.replace(/[^A-Za-z0-9_]/g, '_') || 'coupler';
  for (let i = 1; ; i++) if (!taken.has(`${base}_${i}`)) return `${base}_${i}`;
}

/** Why a coupler can't be made between these nodes; null when it can. One node makes a hitch for another vehicle. */
export function couplerProblem(doc: Doc, ids: readonly string[]): string | null {
  if (ids.length !== 1 && ids.length !== 2) return 'Pick the node that grabs and the node it holds (edit mode, Tab), or one node for a hitch.';
  if (ids.some((id) => !node(doc, id))) return 'Those nodes are no longer there: pick them again.';
  if (node(doc, ids[0]!)!.options?.couplerTag) return `${ids[0]} is a coupler already: change that one, or pick another node.`;
  return null;
}

/** A coupler on the first node, holding the second. Returns the first node's id. */
export function addCoupler(doc: Doc, ids: readonly string[], tag?: string): string {
  const [a, b] = ids.map((id) => node(doc, id)!);
  // A node already held by its tag keeps it: both couplers hold it.
  const own = typeof b?.options?.tag === 'string' && b.options.tag ? b.options.tag : undefined;
  const t = tag || own || (b ? freeTag(doc) : 'tow_hitch');
  const apart = b ? Math.hypot(a!.pos[0] - b.pos[0], a!.pos[1] - b.pos[1], a!.pos[2] - b.pos[2]) : 0;
  if (b) put(b, { tag: t });
  put(a!, b ? { couplerTag: t, couplerStrength: 'FLT_MAX', couplerRadius: 0.1, couplerStartRadius: Math.max(0.1, Math.ceil(apart * 110) / 100), couplerLock: true } : { couplerTag: t, couplerStrength: 500_000, couplerRadius: 0.4, couplerLockRadius: 0.025, couplerLatchSpeed: 0.3 });
  return a!.id;
}

export function changeCoupler(doc: Doc, id: string, patch: Partial<Omit<Coupler, 'node'>>): void {
  const n = node(doc, id);
  const was = couplersOf(doc).find((c) => c.node === id);
  if (!n || !was) return;
  if (patch.tag !== undefined && patch.tag && patch.tag !== was.tag) {
    // The nodes it holds keep being held, unless another coupler shares them.
    const shared = doc.nodes.some((x) => x.id !== id && x.options?.couplerTag === was.tag);
    if (!shared) for (const h of was.holds) put(node(doc, h)!, { tag: patch.tag });
    put(n, { couplerTag: patch.tag });
  }
  if (patch.holds) {
    const tag = patch.tag || was.tag;
    for (const x of doc.nodes) if (x.options?.tag === tag && !patch.holds.includes(x.id)) put(x, { tag: undefined });
    for (const h of patch.holds) if (h !== id && node(doc, h)) put(node(doc, h)!, { tag });
  }
  if (patch.kind) put(n, { couplerLock: patch.kind === 'locked' ? true : undefined, couplerWeld: patch.kind === 'welded' ? true : undefined });
  if (patch.strength !== undefined) put(n, { couplerStrength: patch.strength === null ? 'FLT_MAX' : patch.strength });
  if (patch.radius !== undefined) put(n, { couplerRadius: patch.radius });
  if (patch.startRadius !== undefined) put(n, { couplerStartRadius: patch.startRadius ?? undefined });
  if (patch.lockRadius !== undefined) put(n, { couplerLockRadius: patch.lockRadius });
  if (patch.latchSpeed !== undefined) put(n, { couplerLatchSpeed: patch.latchSpeed });
  if (patch.breakGroup !== undefined) put(n, { breakGroup: patch.breakGroup || undefined });
}

/** The coupler gone, and its tag from what it held, unless another coupler still holds that. */
export function removeCoupler(doc: Doc, id: string): void {
  const n = node(doc, id);
  const tag = n?.options?.couplerTag;
  if (!n || !tag) return;
  put(n, { ...Object.fromEntries(COUPLER_KEYS.map((k) => [k, undefined])), breakGroup: undefined });
  if (!doc.nodes.some((x) => x.options?.couplerTag === tag)) for (const x of doc.nodes) if (x.options?.tag === tag) put(x, { tag: undefined });
}
