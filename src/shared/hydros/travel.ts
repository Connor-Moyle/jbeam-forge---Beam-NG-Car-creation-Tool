import type { Project } from '../project/schema';
import { rotateAbout } from '../hinges/geometry';

type V3 = readonly [number, number, number];

/** A ram stops this share short of fully open, so it doesn't lean on the hinge's end stop. */
const OPEN_SHARE = 0.95;

/**
 * How far a ram between a hinged part and the rest of the car may go: from shut (as built) to the
 * hinge's opening angle. The presets' own travel knew nothing of the hinge: a boot lid's ram pushed
 * it to 137% and pulled it to 56% of its length in the game and broke 60 beams. Null when the ram
 * works no hinge, or both its ends ride on the same part.
 */
export function hingeTravel(doc: Pick<Project, 'parts' | 'nodes' | 'hinges'>, hydro: { id1: string; id2: string }): { inLimit: number; outLimit: number } | null {
  const a = doc.nodes.find((n) => n.id === hydro.id1);
  const b = doc.nodes.find((n) => n.id === hydro.id2);
  if (!a || !b) return null;
  const rides = (partId: string, on: string): boolean => {
    for (let id: string | null | undefined = partId, depth = 0; id && depth < 32; depth++) {
      if (id === on) return true;
      id = doc.parts.find((p) => p.id === id)?.parentPartId;
    }
    return false;
  };
  for (const h of doc.hinges) {
    const aMoves = rides(a.partId, h.partId);
    if (aMoves === rides(b.partId, h.partId)) continue;
    const [moving, still] = (aMoves ? [a.pos, b.pos] : [b.pos, a.pos]) as [V3, V3];
    const length = (deg: number) => {
      const p = rotateAbout(moving, h.axis[0], h.axis[1], deg * h.direction);
      return Math.hypot(p[0] - still[0], p[1] - still[1], p[2] - still[2]);
    };
    const built = length(0);
    if (built < 0.01) return null;
    const open = h.openAngle * OPEN_SHARE;
    // Up to where it would start going the other way again: a ram can't push past that point.
    const out = length(open * 0.02) > built;
    let end = built;
    for (let i = 1; i <= 60; i++) {
      const l = length((open * i) / 60);
      if (out ? l < end : l > end) break;
      end = l;
    }
    const share = Math.round((end / built) * 100) / 100;
    return out ? { inLimit: 1, outLimit: Math.min(4, Math.max(1, share)) } : { inLimit: Math.max(0.05, Math.min(1, share)), outLimit: 1 };
  }
  return null;
}
