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

/**
 * Which of its points hold the fuel, the coolant or the nitrous: the game uses "engineGroup" up as it
 * loads a car, so only the part's own file still says it. Without it the tanks weighed nothing (0.5 kg
 * points for 6 kg ones, light enough to shake the ETK I's rear window out) and no radiator could leak.
 */
export function engineGroups(body: JbeamObject | undefined): Map<string, string | string[]> {
  const out = new Map<string, string | string[]>();
  for (const { values, options } of rowsOf(body?.nodes).rows) {
    const id = values.id;
    const said = options.engineGroup;
    const names = (Array.isArray(said) ? said : [said]).filter((s): s is string => typeof s === 'string' && s !== '' && s.length <= 200);
    if (typeof id === 'string' && names.length) out.set(id, names.length > 1 ? names : names[0]!);
  }
  return out;
}

const FLEX_SAID = ['deformGroup', 'deformMaterialBase', 'deformMaterialDamaged', 'deformSound', 'deformVolume', 'breakGroup'];

/**
 * The meshes a part shows or not by what else is fitted: the 200BX's battery and washer bottle move out of the
 * way when an engine says "relocateBattery". Each with its rule and the groups it hangs on.
 */
export function swappedMeshes(body: JbeamObject | undefined): { mesh: string; on: string; disable: string; more: Record<string, string | number> }[] {
  return rowsOf(body?.flexbodies).rows.flatMap(({ values, options }) => {
    const { mesh } = values;
    const rule = options.disable;
    if (typeof mesh !== 'string' || mesh.startsWith('$') || typeof rule !== 'string' || !rule.includes('$components') || rule.length > 200) return [];
    const more = Object.fromEntries(FLEX_SAID.flatMap((k) => (typeof options[k] === 'string' && options[k] !== '' || typeof options[k] === 'number' ? [[k, options[k]]] : [])));
    return [{ mesh, on: JSON.stringify(Object.entries(values).find(([c]) => c !== 'mesh' && !/nonFlex/i.test(c))?.[1] ?? null), disable: rule, more }];
  });
}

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

/** The same sections with the configuration's own tuning as what they start at (the Racetruck's fuel load). */
export function tunedSections(sections: System['sections'], vars: Readonly<Record<string, number>>): System['sections'] {
  const { header, rows } = rowsOf(sections.variables);
  if (!rows.some((r) => typeof r.values.name === 'string' && vars[r.values.name] !== undefined)) return sections;
  return { ...sections, variables: tableOf(header, rows.map((r) => ({ ...r, values: { ...r.values, default: vars[r.values.name as string] ?? r.values.default ?? 0 } }))) };
}

/** Of a configuration's tuning, what these parts' own variables take. */
export function tuningOf(parts: Iterable<JbeamObject>, vars: Readonly<Record<string, number>>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const body of parts) for (const r of rowsOf(body.variables).rows) if (typeof r.values.name === 'string' && typeof vars[r.values.name] === 'number') out[r.values.name] = vars[r.values.name]!;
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
export function slotVariables(body: JbeamObject | undefined, slot: string, nth = 0): JbeamObject {
  const vars = slotOptions(body, slot, nth).variables;
  return isJbeamObject(vars ?? null) ? (vars as JbeamObject) : {};
}

/** A slot row's settings: where it puts what is in it, and its variables. `nth`: which of the rows with that name. */
export function slotOptions(body: JbeamObject | undefined, slot: string, nth = 0): JbeamObject {
  return slotRows(body, slot)[nth]?.options ?? {};
}

function slotRows(body: JbeamObject | undefined, slot: string) {
  for (const section of [body?.slots2, body?.slots]) {
    const rows = rowsOf(section).rows.filter((r) => r.values.name === slot || r.values.type === slot);
    if (rows.length) return rows;
  }
  return [];
}

/** A slot of the car: what is in it, and which it is of the ones with its name on the part above. */
export interface Slotted {
  part: string;
  path: string;
  slot: string;
  nth: number;
}

/**
 * The car's slots, the car itself first. A part can have the same slot twice, the game fitting the part in
 * it at each (the ETK I's two number plate bulbs) but listing it once: the second is added after the first.
 */
export function carSlots(main: string | undefined, tree: readonly { part: string; path?: string | null; slot: string }[], find: (part: string) => JbeamObject | undefined): Slotted[] {
  const listed = [{ part: main ?? '', path: '/', slot: '' }, ...tree.map((r) => ({ part: r.part, path: r.path ?? '', slot: r.slot }))];
  const partAt = new Map(listed.map((s) => [s.path, s.part]));
  return listed.flatMap((s, i) => {
    const rows = i && s.part ? slotRows(find(partAt.get(s.path.replace(/[^/]+\/$/, '')) ?? main ?? ''), s.slot).length : 1;
    return Array.from({ length: Math.max(1, rows) }, (_, nth) => ({ ...s, path: nth ? s.path.replace(/\/$/, `#${nth + 1}/`) : s.path, nth }));
  });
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
  const vars = isJbeamObject(options.variables ?? null) ? (options.variables as JbeamObject) : {};
  // A shared seat (off-road, race, vintage) doesn't know whose it is: the slot it sits in does.
  const id = slot.replace(/^seat_occupant_?/, '') || (typeof vars.$seatID === 'string' ? vars.$seatID : '');
  if (!move || !/^[A-Z0-9][A-Za-z0-9]{0,5}$/.test(id)) return null;
  return {
    part,
    id,
    move: [move.x ?? 0, move.y ?? 0, move.z ?? 0],
    turn: Object.fromEntries(Object.entries(options).flatMap(([k, v]) => (/^node(Rotate|Move|Offset)\d*$/.test(k) && k !== 'nodeMove' && xyz(v) ? [[k, xyz(v)!]] : []))),
    vars: Object.fromEntries(Object.entries(vars).filter((e): e is [string, string | number | boolean] => ['string', 'number', 'boolean'].includes(typeof e[1]))),
  };
}
