/**
 * A name as the game's files give it, in English. Since 0.40 that is often a translation key whose
 * last piece is the English text, with the brands apart:
 * { txt: "ui.vehicleconfig.information.name.BRAND Front Struts", ctx: { brand1: "ui.vehicleconfig.brand.ttSport" } }
 * → "ttSport Front Struts". Nothing needs the game's language files.
 */

const KEY = /^(?:ui\.vehicleconfig\.(?:information\.\w+|slot\.\w+|\w+)|vehiclesData\.\w+)\./;
/** Keys that say how to put a name together, rather than being one. */
const MADE_OF: Record<string, string[]> = {
  'ui.vehicleconfig.generic.numberedSlotName': ['name', 'number'],
  'ui.vehicleconfig.generic.tireName': ['size', 'type'],
  'ui.vehicleconfig.generic.wheelName': ['size', 'type', 'color'],
  'ui.vehicleconfig.generic.wheelNameNoColor': ['size', 'type'],
};

export function gameText(v: unknown, depth = 0): string {
  if (typeof v === 'string') return tidy(v.trim().replace(KEY, '').replace(/\bBRAND\b/g, ''));
  if (typeof v !== 'object' || v === null || Array.isArray(v) || depth > 4) return '';
  const { txt, ctx } = v as { txt?: unknown; ctx?: unknown };
  // Before 0.40 a name could be one text per language.
  if (typeof txt !== 'string') return tidy(Object.values(v).find((x): x is string => typeof x === 'string' && !!x.trim()) ?? '');
  const parts = (typeof ctx === 'object' && ctx !== null ? ctx : {}) as Record<string, unknown>;
  const made = MADE_OF[txt.trim()];
  if (made) return tidy(made.map((k) => (k === 'color' ? gameText(parts[k], depth + 1) && `(${gameText(parts[k], depth + 1)})` : k === 'size' || k === 'number' ? String((parts[k] as string | number | undefined) ?? '') : gameText(parts[k], depth + 1))).join(' '));
  let n = 0;
  return tidy(txt.trim().replace(KEY, '').replace(/\bBRAND\b/g, () => gameText(parts[`brand${++n}`], depth + 1)));
}

const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();
