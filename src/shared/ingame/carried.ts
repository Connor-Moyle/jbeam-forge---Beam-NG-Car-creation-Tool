import { isJbeamObject, type JbeamObject, type JbeamValue } from '../jbeam/parse';
import type { System } from '../systems/schema';
import { isTable, rowsOf, tableOf } from '../systems/sections';

/**
 * What else a driven car's parts say, beyond the structure and meshes: which lights glow when, its
 * gauges, horn, mirrors, tanks, stability control, pop-up headlights. It comes over as systems, so
 * the copy does what the car does and all of it can be changed.
 */

/** Brought over another way, or only about the original's own file. */
const ELSEWHERE = new Set([
  'information', 'slotType', 'slots', 'slots2', 'nodes', 'beams', 'triangles', 'quads', 'flexbodies', 'refNodes', 'torsionbars', 'rails', 'slidenodes', 'pressureWheels', 'wheels', 'hubWheels',
  'triggers', 'triggers2', 'triggerEventLinks', 'triggerEventLinks2', 'skinName', 'globalSkin', 'dynDecalMaterials', 'licenseplateFormat', 'authors', 'name', 'value', 'partName',
]);

/** Values worked out by the game from its tuning variables ("$fuel", "$=$a*2"). */
export const isVariable = (v: JbeamValue | undefined): v is string => typeof v === 'string' && /^\$(=|[A-Za-z_])/.test(v) && !v.startsWith('$components');

function eachString(v: JbeamValue, see: (s: string) => void): void {
  if (typeof v === 'string') see(v);
  else if (Array.isArray(v)) for (const x of v) eachString(x, see);
  else if (isJbeamObject(v)) for (const x of Object.values(v)) eachString(x, see);
}

/** Null: there is no such value, and the game leaves the setting out. */
function replaced(v: JbeamValue, to: (s: string) => JbeamValue | null): JbeamValue | null {
  if (typeof v === 'string') return to(v);
  // A table's places count: one without a value stays, empty.
  if (Array.isArray(v)) return v.map((x) => replaced(x, to) ?? '');
  if (!isJbeamObject(v)) return v;
  return Object.fromEntries(Object.entries(v).flatMap(([k, x]) => {
    const y = replaced(x, to);
    return y === null && x !== null ? [] : [[k, y]];
  }));
}

/** Without the coupler controllers that came over as hinges. */
export function withoutLatches(sections: System['sections'], latches: ReadonlySet<string>): System['sections'] {
  return carriedSections(sections, latches, true);
}

/** The sections of one of the car's parts to bring over. `latches`: coupler controllers to leave out. */
export function carriedSections(body: JbeamObject, latches: ReadonlySet<string> = new Set(), already = false): System['sections'] {
  const out: System['sections'] = {};
  for (const [name, v] of Object.entries(body)) {
    if ((!already && ELSEWHERE.has(name)) || name.startsWith('scale') || latches.has(name) || name === 'variables') continue;
    if (name === 'controller' && isTable(v)) {
      const { header, rows } = rowsOf(v);
      const kept = rows.filter((r) => !(r.values.fileName === 'advancedCouplerControl' && typeof r.options.name === 'string' && latches.has(r.options.name)));
      if (kept.length) out[name] = tableOf(header, kept);
    } else if (Array.isArray(v) ? v.length > 1 : isJbeamObject(v) && Object.keys(v).length > 0) out[name] = v;
  }
  // The tuning settings those sections follow, so they can still be set in the game's parts menu.
  const used = new Set<string>();
  eachString(out, (s) => {
    if (isVariable(s)) for (const m of s.matchAll(/\$[A-Za-z_]\w*/g)) used.add(m[0]);
  });
  const { header, rows } = rowsOf(body.variables);
  const own = rows.filter((r) => typeof r.values.name === 'string' && used.has(r.values.name));
  if (own.length) out.variables = tableOf(header, own);
  return out;
}

/** The variables and formulas in those sections that nothing in them defines: the game works them out. */
export function openValues(sections: System['sections']): string[] {
  const own = new Set(rowsOf(sections.variables).rows.map((r) => r.values.name));
  const out = new Set<string>();
  eachString(sections, (s) => {
    if (isVariable(s) && [...s.matchAll(/\$[A-Za-z_]\w*/g)].some((m) => !own.has(m[0]))) out.add(s);
  });
  return [...out];
}

/** The sections with those worked out: null is one the game has no value for, and one not asked about stays as it's written. */
export function withValues(sections: System['sections'], values: ReadonlyMap<string, JbeamValue | null>): System['sections'] {
  return replaced(sections, (s) => (values.has(s) ? values.get(s)! : s)) as System['sections'];
}

/** What a part's slot gives whatever is in it ("$posX" of the left bulb): the same part may sit in several. */
export function slotVariables(body: JbeamObject | undefined, slot: string): JbeamObject {
  const vars = slotOptions(body, slot).variables;
  return isJbeamObject(vars ?? null) ? (vars as JbeamObject) : {};
}

/** A slot row's settings: where it puts what is in it, and its variables. */
export function slotOptions(body: JbeamObject | undefined, slot: string): JbeamObject {
  for (const section of [body?.slots2, body?.slots]) {
    const row = rowsOf(section).rows.find((r) => r.values.name === slot || r.values.type === slot);
    if (row) return row.options;
  }
  return {};
}

/** Someone's place on one of the car's parts: the slot's settings with the game's values in them. */
export interface Seated {
  part: string;
  id: string;
  move: [number, number, number];
  turn: Record<string, Record<string, number>>;
  vars: Record<string, string | number | boolean>;
}

/** A `seat_occupant` slot's settings, worked out, as a place to sit. Null when it doesn't say where. */
export function seated(part: string, slot: string, options: JbeamObject): Seated | null {
  const xyz = (v: JbeamValue | undefined) => (isJbeamObject(v ?? null) ? Object.fromEntries(Object.entries(v as JbeamObject).filter((e): e is [string, number] => typeof e[1] === 'number')) : null);
  const move = xyz(options.nodeMove);
  const id = slot.replace(/^seat_occupant_?/, '');
  if (!move || !/^[A-Z0-9][A-Za-z0-9]{0,5}$/.test(id)) return null;
  const vars = isJbeamObject(options.variables ?? null) ? (options.variables as JbeamObject) : {};
  return {
    part,
    id,
    move: [move.x ?? 0, move.y ?? 0, move.z ?? 0],
    turn: Object.fromEntries(Object.entries(options).flatMap(([k, v]) => (/^node(Rotate|Move|Offset)\d*$/.test(k) && k !== 'nodeMove' && xyz(v) ? [[k, xyz(v)!]] : []))),
    vars: Object.fromEntries(Object.entries(vars).filter((e): e is [string, string | number | boolean] => ['string', 'number', 'boolean'].includes(typeof e[1]))),
  };
}
