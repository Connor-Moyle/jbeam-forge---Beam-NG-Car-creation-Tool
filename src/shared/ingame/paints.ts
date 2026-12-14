import type { Paint, Project } from '../project/schema';

/** A paint as the game's Lua gives it. */
export interface LivePaint {
  baseColor?: unknown;
  metallic?: unknown;
  roughness?: unknown;
  clearcoat?: unknown;
  clearcoatRoughness?: unknown;
}

const within = (v: unknown, max = 1): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, v)) : 0);

function paintOf(id: string, name: string, p: LivePaint): Paint | null {
  const c = Array.isArray(p.baseColor) ? (p.baseColor as unknown[]) : null;
  if (!c || c.length < 3) return null;
  const alpha = within(c[3] ?? 1, 2);
  return {
    id, name, color: [within(c[0]), within(c[1]), within(c[2])], ...(alpha !== 1 ? { alpha } : {}),
    metallic: within(p.metallic), roughness: within(p.roughness), clearcoat: within(p.clearcoat), clearcoatRoughness: within(p.clearcoatRoughness),
  };
}

const figures = (p: Paint): number[] => [...p.color, p.metallic, p.roughness, p.clearcoat, p.clearcoatRoughness];
const alike = (a: Paint, b: Paint): boolean => figures(b).every((v, i) => Math.abs(v - figures(a)[i]!) < 0.006);

/** The car's factory paints, and the three it wears: one of them each, or a paint of its own. */
export function paintsFromGame(list: Readonly<Record<string, LivePaint>>, worn: readonly LivePaint[]): Project['paints'] {
  const out: Paint[] = Object.entries(list).sort(([a], [b]) => a.localeCompare(b)).flatMap(([name, p], i) => paintOf(`game_${i + 1}`, name, p) ?? []);
  const defaults = [0, 1, 2].map((i) => {
    const p = worn[i] && paintOf(`worn_${i + 1}`, `As opened ${i + 1}`, worn[i]);
    if (!p) return null;
    const had = out.find((x) => alike(x, p));
    if (!had) out.push(p);
    return (had ?? p).id;
  });
  return { list: out, defaults: defaults as Project['paints']['defaults'] };
}
