import { gameText } from './gameText';
import { namedMeshes } from '../jbeam/meshFormula';
import { isJbeamObject, type JbeamObject } from '../jbeam/parse';
import { readTable } from '../jbeam/tables';
import { definedNodes, externalNodeRefs, type V3 } from '../suspension/transplant';
import { placingMatrix, type Placing } from '../jbeam/placing';
import { firstSlotType, fittingDefaults, slotTypesOf } from '../jbeam/slots';
import { tyreOf } from '../suspension/arch';
import { jbeamMaterialRefs } from '../export/materialRefs';
import { findOptions, isGameWheelPart, type SetOptions } from '../suspension/options';
import { engineSpecs, gearboxSpecs, isEnginePart, isGearboxPart, partTitle } from '../powertrain/specs';

/**
 * Cutting complete suspensions, engines, gearboxes and panels out of a car of the game's: what
 * belongs to each, what it bolts to, and a small DAE of just its meshes. No file access here: the
 * desktop app does it for every car of the install, the in-game version for the car being driven.
 */

export interface PartObject {
  vehicle: string;
  vehicleName: string;
  part: string;
  partName: string;
  slotType: string;
  category: string;
  meshes: string[];
}

const KINDS: [RegExp, string][] = [
  [/hubcap/i, 'Hubcaps'],
  [/brake/i, 'Brakes'],
  [/strutbrace|strut_brace/i, 'Strut Braces'],
  [/steer/i, 'Steering'],
  [/swaybar|sway_bar|antiroll/i, 'Sway Bars'],
  [/coilover|spring|shock|damper|strut/i, 'Springs & Dampers'],
  [/diff|halfshaft|driveshaft|axle|transfer/i, 'Axles & Differentials'],
  [/suspension|wishbone|trailingarm|leaf|knuckle|hub|subframe/i, 'Suspension'],
];

/** What kind of object a part is, from its slot type (null: not a suspension-area part). */
export function categoryOf(slotType: string): string | null {
  const kind = KINDS.find(([re]) => re.test(slotType))?.[1];
  if (!kind) return null;
  if (kind !== 'Suspension') return kind;
  // Front and rear suspension read as different kits.
  return /_F(_|$)|front/i.test(slotType) ? 'Front Suspension' : /_R(_|$)|rear/i.test(slotType) ? 'Rear Suspension' : 'Suspension';
}

export function partsOf(doc: JbeamObject, vehicle: string, vehicleName: string): PartObject[] {
  const out: PartObject[] = [];
  for (const [part, body] of Object.entries(doc)) {
    if (!isJbeamObject(body)) continue;
    const slotType = firstSlotType(body);
    const category = categoryOf(slotType);
    if (!category || !Array.isArray(body.flexbodies)) continue;
    const meshes = [...new Set(body.flexbodies.slice(1).flatMap((row) => (Array.isArray(row) && typeof row[0] === 'string' ? [row[0]] : [])))];
    if (!meshes.length) continue;
    const info = isJbeamObject(body.information) ? body.information : null;
    const partName = gameText(info?.name) || part;
    out.push({ vehicle, vehicleName, part, partName, slotType, category, meshes });
  }
  return out;
}

// ---------------------------------------------------------------- DAE subsets

export interface DaeDoc {
  text: string;
  /** node name → [start, end) of its <node> element. */
  nodes: Map<string, [number, number]>;
}

/** End of the <node> element opened at `from` (nested nodes included). */
function nodeEnd(text: string, from: number): number {
  let depth = 0;
  let i = from;
  for (;;) {
    const open = text.indexOf('<node', i);
    const close = text.indexOf('</node>', i);
    if (close < 0) return text.length;
    if (open >= 0 && open < close) {
      const tagEnd = text.indexOf('>', open);
      // <node …/> opens and closes at once.
      if (text[tagEnd - 1] !== '/') depth++;
      else if (depth === 0) return tagEnd + 1;
      i = tagEnd + 1;
    } else {
      depth--;
      i = close + 7;
      if (depth === 0) return i;
    }
  }
}

export function indexDae(text: string): DaeDoc {
  const nodes = new Map<string, [number, number]>();
  for (const m of text.matchAll(/<node\b[^>]*\bname="([^"]+)"[^>]*>/g)) {
    // Some are written with a space at the end ("eu_hubcap_motif "), which the game takes off.
    const name = m[1]!.trim();
    if (name && !nodes.has(name)) nodes.set(name, [m.index, nodeEnd(text, m.index)]);
  }
  return { text, nodes };
}

const between = (text: string, open: string, close: string): string | null => {
  const a = text.indexOf(open);
  const b = a < 0 ? -1 : text.indexOf(close, a);
  return a < 0 || b < 0 ? null : text.slice(a, b + close.length);
};

/** A mesh under another name, where its flexbody row puts it. */
export interface MeshCopy extends Placing {
  of: string;
}

/** The node as a copy of its own: renamed, with its row's place before whatever places it already. */
function placedNode(node: string, name: string, copy: MeshCopy): string {
  const end = node.indexOf('>') + 1;
  const tag = node.slice(0, end).replace(/\bname="[^"]*"/, () => `name="${name}"`);
  const own = (s: string) => s.replace(/(<node\b[^>]*?)\bid="([^"]*)"/g, (_m, a: string, id: string) => `${a}id="${id}__${name}"`);
  return own(`${tag}${copy.pos || copy.rot || copy.scale ? `<matrix sid="placed">${placingMatrix(copy).map((n) => Number(n.toFixed(9))).join(' ')}</matrix>` : ''}${node.slice(end)}`);
}

/** A DAE holding just these nodes (from one or more source DAEs), with plain materials that keep the game's names. */
export function subsetDae(sources: { doc: DaeDoc; names: string[] }[], shade: string, texture: (material: string) => string | null = () => null, copies: ReadonlyMap<string, MeshCopy> = new Map()): string | null {
  const nodes: string[] = [];
  const geometries: string[] = [];
  const materials = new Set<string>();
  const had = new Set<string>();
  sources.forEach(({ doc, names }, d) => {
    const prefix = sources.length > 1 ? `d${d}_` : '';
    for (const name of names) {
      const copy = copies.get(name);
      const range = doc.nodes.get(copy?.of ?? name);
      if (!range) continue;
      let node = doc.text.slice(range[0], range[1]);
      for (const url of node.matchAll(/url="#([^"]+)"/g)) {
        const id = url[1]!;
        // Drawn twice (a left hub and a right one), in the file once.
        if (had.has(prefix + id)) continue;
        had.add(prefix + id);
        const g = doc.text.indexOf(`<geometry id="${id}"`);
        const end = g < 0 ? -1 : doc.text.indexOf('</geometry>', g);
        if (end > 0) geometries.push(doc.text.slice(g, end + '</geometry>'.length).replace(`id="${id}"`, `id="${prefix}${id}"`));
      }
      if (prefix) node = node.replace(/url="#/g, `url="#${prefix}`).replace(/\bid="/g, `id="${prefix}`);
      // Materials: the game's material name without Blender's "-material" suffix.
      node = node.replace(/target="#([^"]+)"/g, (_m, t: string) => {
        const mat = t.replace(/-material$/, '');
        materials.add(mat);
        return `target="#${mat}-m"`;
      });
      if (copy) node = placedNode(node, name, copy);
      else node = node.replace(/^(<node\b[^>]*?\bname=")([^"]*)"/, (all, a: string, had: string) => (had !== had.trim() ? `${a}${had.trim()}"` : all));
      nodes.push(node);
    }
  });
  if (!nodes.length) return null;
  const asset = between(sources[0]!.doc.text, '<asset>', '</asset>') ?? '<asset><unit name="meter" meter="1"/><up_axis>Z_UP</up_axis></asset>';
  const mats = [...materials];
  return `<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
${asset}
<library_images>
${mats
  .flatMap((m) => {
    const t = texture(m);
    return t ? [`<image id="${m}-img" name="${m}-img"><init_from>${t}</init_from></image>`] : [];
  })
  .join('\n')}
</library_images>
<library_effects>
${mats.map((m) => (texture(m) ? `<effect id="${m}-fx"><profile_COMMON><newparam sid="${m}-surface"><surface type="2D"><init_from>${m}-img</init_from></surface></newparam><newparam sid="${m}-sampler"><sampler2D><source>${m}-surface</source></sampler2D></newparam><technique sid="common"><lambert><diffuse><texture texture="${m}-sampler" texcoord="UVMap"/></diffuse></lambert></technique></profile_COMMON></effect>` : `<effect id="${m}-fx"><profile_COMMON><technique sid="common"><lambert><diffuse><color>${shade} 1</color></diffuse></lambert></technique></profile_COMMON></effect>`)).join('\n')}
</library_effects>
<library_materials>
${mats.map((m) => `<material id="${m}-m" name="${m}"><instance_effect url="#${m}-fx"/></material>`).join('\n')}
</library_materials>
<library_geometries>
${geometries.join('\n')}
</library_geometries>
<library_visual_scenes>
<visual_scene id="Scene" name="Scene">
${nodes.join('\n')}
</visual_scene>
</library_visual_scenes>
<scene><instance_visual_scene url="#Scene"/></scene>
</COLLADA>
`;
}

/** The game material names a subset uses (as subsetDae names them). */
export function subsetMaterials(sources: { doc: DaeDoc; names: string[] }[]): string[] {
  const out = new Set<string>();
  for (const { doc, names } of sources) {
    for (const name of names) {
      const r = doc.nodes.get(name);
      if (!r) continue;
      for (const m of doc.text.slice(r[0], r[1]).matchAll(/target="#([^"]+)"/g)) out.add(m[1]!.replace(/-material$/, ''));
    }
  }
  return [...out];
}

/** A part name as a folder or file name. */
export const safe = (s: string) => s.replace(/[<>:"/\\|?*]+/g, '-').replace(/^\.+/, '_').trim();

/** What kind of suspension a set is, from its part and mesh names. */
export function suspensionType(text: string): string {
  const t = text.toLowerCase();
  if (/leaf/.test(t)) return 'Leaf spring';
  if (/torsion/.test(t)) return 'Torsion beam';
  if (/swing ?axle|swing ?arm/.test(t)) return 'Swing axle';
  if (/trailing/.test(t)) return 'Trailing arm';
  if (/(live|solid|beam) ?axle|[34]-? ?link|torque ?tube|tandem|axle_r\b|axle_f\b/.test(t)) return 'Solid axle';
  if (/multi-?link/.test(t)) return 'Multi-link';
  if (/upperarm|upper_arm|wishbone|dwb/.test(t)) return 'Double wishbone';
  if (/strut/.test(t)) return 'MacPherson strut';
  return 'Independent';
}

/** Default part names a part's slots fill ("slots" and the newer "slots2"). */
export function slotDefaults(body: JbeamObject): string[] {
  const out: string[] = [];
  for (const key of ['slots', 'slots2'] as const) {
    const table = body[key];
    if (!Array.isArray(table) || !Array.isArray(table[0])) continue;
    const header = (table[0] as unknown[]).map(String);
    const col = header.indexOf('default');
    if (col < 0) continue;
    for (const row of table.slice(1)) if (Array.isArray(row) && typeof row[col] === 'string' && row[col]) out.push(row[col]);
  }
  return out;
}

const NOT_SUSPENSION = /^wheel|^tire|tyre|hubcap|cladding|mudflap|fender|trim|skin|paint|licenseplate/i;

const SET_CATEGORIES = new Set(['Front Suspension', 'Rear Suspension', 'Suspension']);

/**
 * Which parts are a whole suspension, told from their slots. Most cars call the slot a suspension;
 * the American semi's front end is a "us_semi_axle_F", hung on the frame with its springs, shocks,
 * steering and hubs in it. An axle counts when the hubs hang on it and it isn't itself a piece of
 * a suspension (the tandem's axles sit in one).
 */
export function suspensionRoots(pool: Iterable<JbeamObject>, car?: Iterable<JbeamObject>): (body: JbeamObject) => boolean {
  const all = [...pool];
  const named = (slotType: string) => SET_CATEGORIES.has(categoryOf(slotType) ?? '') && /suspension|axle/i.test(slotType);
  const inSuspensions = declaredSlotTypes(all.filter((b) => named(firstSlotType(b))));
  const is = (body: JbeamObject) => {
    const slotType = firstSlotType(body);
    if (named(slotType)) return true;
    return /axle/i.test(slotType) && categoryOf(slotType) === 'Axles & Differentials' && !/diff|shaft|transfer|hub/i.test(slotType) && !inSuspensions.has(slotType) && [...declaredSlotTypes([body])].some((t) => /hub/i.test(t));
  };
  if (!car) return is;
  const own = [...car];
  const slots = declaredSlotTypes(own);
  if (own.some(is) || all.some((b) => slots.has(firstSlotType(b)) && is(b))) return is;
  // The city bus: axles on airbags with the wheels straight on them, no hubs.
  const wheelAxle = (body: JbeamObject) => {
    const slotType = firstSlotType(body);
    return slots.has(slotType) && /axle/i.test(slotType) && !/diff|shaft|transfer|hub/i.test(slotType) && Array.isArray(body.nodes) && [...declaredSlotTypes([body])].some((t) => /wheeldata|^wheel|_wheel/i.test(t));
  };
  if (own.some(wheelAxle)) return wheelAxle;
  return (body) => is(body) || (slots.has(firstSlotType(body)) && /hub/i.test(firstSlotType(body)) && Array.isArray(body.pressureWheels) && Array.isArray(body.nodes));
}

const PANEL_KINDS: [RegExp, string][] = [
  [/hood|bonnet/i, 'Hoods'],
  [/trunk|tailgate|hatch|boot|liftgate/i, 'Trunks & tailgates'],
  [/fender_?flare|flare/i, 'Fender flares'],
  [/bumper/i, 'Bumpers'],
  [/fender|wing_?F/i, 'Fenders'],
  [/door/i, 'Doors'],
  [/spoiler|wing/i, 'Spoilers & wings'],
  [/skirt|sidestep|rocker|running_?board/i, 'Side skirts'],
  [/mirror/i, 'Mirrors'],
  [/grille/i, 'Grilles'],
  [/lip|splitter|diffuser|valance/i, 'Lips & diffusers'],
  [/roof|hardtop|softtop|sunroof/i, 'Roofs'],
];

/** Which kind of body panel a slot takes (null: not a body panel, e.g. glass, lights or trim inside). */
export function panelCategory(slotType: string): string | null {
  if (/glass|window|light|lamp|interior|dash|seat|trim_?in|handle|hinge|latch|strut|reinforce|support|bracket|mount|ecu|radiator|intercooler|licen[cs]e|plate/i.test(slotType)) return null;
  return PANEL_KINDS.find(([re]) => re.test(slotType))?.[1] ?? null;
}

/**
 * A part with the slots whose default part doesn't exist left empty. The game has a few of its own
 * (the Rock Bouncer's rear suspension names a rear air bump stop no file defines): it leaves such a
 * slot empty without a word, but copied into a mod the name is a part the mod is missing.
 */
export function withoutDeadDefaults(body: JbeamObject, find: (name: string) => JbeamObject | undefined): JbeamObject {
  let out = body;
  for (const key of ['slots', 'slots2'] as const) {
    const table = body[key];
    if (!Array.isArray(table) || !Array.isArray(table[0])) continue;
    const col = table[0].map(String).indexOf('default');
    if (col < 0) continue;
    let changed = false;
    const rows = table.map((row, i) => {
      if (i === 0 || !Array.isArray(row) || typeof row[col] !== 'string' || !row[col] || find(row[col])) return row;
      changed = true;
      const copy = [...row];
      copy[col] = '';
      return copy;
    });
    if (changed) out = { ...out, [key]: rows };
  }
  return out;
}

/** A suspension as the game fits it: the part plus the defaults of its slots, all the way down. */
export function suspensionClosure(start: string, find: (name: string) => JbeamObject | undefined, max = 120, sharedSlots?: ReadonlySet<string>): string[] {
  // Wheels, tyres and trim hang off the hubs' slots, but they aren't the suspension. Except a wheel
  // only this car has (the Covet 3-wheel's tractor wheel): nothing in common fits its slot, so the
  // set brings it along or the hub's slot is left pointing at a part the mod doesn't have.
  return partClosure(start, find, (b) => slotTypesOf(b).some((t) => NOT_SUSPENSION.test(t) && (!sharedSlots || !/^(wheel|tire)/i.test(t) || sharedSlots.has(t))), max);
}

/** An engine without its gearbox (that belongs to the gearbox workshop), wheels or body parts. */
export function engineClosure(start: string, find: (name: string) => JbeamObject | undefined, max = 120): string[] {
  return partClosure(start, find, (b) => isGearboxPart(b) || slotTypesOf(b).some((t) => /transmission|transaxle|gearbox|^wheel|^tire/i.test(t)), max);
}

/** A part and the defaults of its slots, all the way down; `skip` leaves out branches (not the start). */
export function partClosure(start: string, find: (name: string) => JbeamObject | undefined, skip: (body: JbeamObject) => boolean, max = 120): string[] {
  const seen: string[] = [];
  const queue = [start];
  while (queue.length && seen.length < max) {
    const name = queue.shift()!;
    if (seen.includes(name)) continue;
    const body = find(name);
    if (!body) continue;
    if (seen.length && skip(body)) continue;
    seen.push(name);
    queue.push(...slotDefaults(body));
  }
  return seen;
}

/**
 * The set's own nodes that the rest of its car also holds with beams: the Autobello's front
 * crossmember node fx0 hangs from the body as well as from the hubs, and without the body it swung
 * free. Parts that go in the set's own slots, or replace it, don't count (they come and go with it).
 */
/** A car's own parts, those of its stock build first (its main part and its slots' defaults, all the way down), then the rest and its engines. */
export function stockFirst(own: ReadonlyMap<string, JbeamObject>, find: (name: string) => JbeamObject | undefined, engineParts: readonly JbeamObject[] = []): JbeamObject[] {
  const mains = [...own].filter(([, b]) => slotTypesOf(b).includes('main')).map(([n]) => n);
  const stock = new Set(mains.flatMap((m) => partClosure(m, find, () => false, 5000)));
  const first = [...own].filter(([n]) => stock.has(n)).map(([, b]) => b);
  const rest = [...own].filter(([n]) => !stock.has(n)).map(([, b]) => b);
  return [...first, ...rest, ...engineParts];
}

/** Glow map entries the set's material swaps name that only other parts of its car define. */
export function borrowedGlows(closure: Readonly<Record<string, JbeamObject>>, carParts: ReadonlyMap<string, JbeamObject>): JbeamObject {
  const have = new Set<string>();
  for (const p of Object.values(closure)) if (isJbeamObject(p.glowMap)) for (const key of Object.keys(p.glowMap)) have.add(key);
  const out: JbeamObject = {};
  for (const name of jbeamMaterialRefs(Object.values(closure))) {
    if (have.has(name)) continue;
    for (const [part, body] of carParts) {
      if (closure[part] || !isJbeamObject(body.glowMap) || !isJbeamObject(body.glowMap[name])) continue;
      out[name] = body.glowMap[name];
      break;
    }
  }
  return out;
}

/** A beam softer than this (N/m) holds nothing in place: a damper, not a mount. */
const WEAK_SPRING = 20_000;
/** An exhaust part whose own nodes reach the rest of the car only through beams softer than this hangs from it on rubbers. */
const HANGER_SPRING = 100_000;

/** Goes up when the rule below changes, so a set cut before gets its held points again (those cut in the game stay for good otherwise). */
export const HELD_RULE = 1;

export function heldByBody(closure: Record<string, JbeamObject>, carParts: ReadonlyMap<string, JbeamObject>): string[] {
  const own = new Set<string>();
  for (const p of Object.values(closure)) for (const id of definedNodes(p).keys()) own.add(id);
  const setSlots = declaredSlotTypes(Object.values(closure));
  for (const p of Object.values(closure)) for (const t of slotTypesOf(p)) setSlots.add(t);
  // What the set itself holds a point of its own by: a spring or a damper (its rate a setting) holds nothing in place.
  const firm = new Map<string, Set<string>>();
  for (const p of Object.values(closure)) {
    if (!Array.isArray(p.beams)) continue;
    try {
      for (const { values, options } of readTable(p.beams).records) {
        const [a, b] = [values['id1:'], values['id2:']];
        if (typeof a !== 'string' || typeof b !== 'string' || (typeof options.beamType === 'string' && options.beamType !== '|NORMAL')) continue;
        if (options.beamSpring !== undefined && !(typeof options.beamSpring === 'number' && options.beamSpring >= HANGER_SPRING)) continue;
        firm.set(a, (firm.get(a) ?? new Set()).add(b));
        firm.set(b, (firm.get(b) ?? new Set()).add(a));
      }
    } catch {
      continue;
    }
  }
  const hanging = (id: string) => (firm.get(id)?.size ?? 0) < 3;
  const held = new Set<string>();
  for (const [name, p] of carParts) {
    if (closure[name] || slotTypesOf(p).some((t) => setSlots.has(t)) || !Array.isArray(p.beams)) continue;
    const defines = definedNodes(p);
    // A point both state (the D-Series' frame and its off-road suspension, each with its own place for the spring's top)
    // is held by the body too, where the set has nothing else to hold it: left out, the spring's top swung free.
    // Only what really holds: a plain beam. A bump stop or a limiter (bounded), a support, a hydro or
    // a pressured beam lets the node move, and counting those had moving suspension nodes bolted down.
    // Nor does a beam with next to no spring (an engine mount's damper, 100 N/m beside 260,000).
    let rows: { a: unknown; b: unknown; type: unknown; spring: unknown; exhaust: unknown }[] = [];
    try {
      rows = readTable(p.beams).records.map((r) => ({ a: r.values['id1:'], b: r.values['id2:'], type: r.options.beamType, spring: r.options.beamSpring, exhaust: r.options.isExhaust }));
    } catch {
      continue;
    }
    const plain = rows.filter((r): r is typeof r & { a: string; b: string } => typeof r.a === 'string' && typeof r.b === 'string' && (typeof r.type !== 'string' || r.type === '|NORMAL'));
    // An exhaust part that only hangs from the car is no body: the pickup's muffler is joined firmly to the
    // exhaust pipe and swings from the frame on rubbers. Taken for the body, the pipe was bolted
    // solid to the frame, worked against the engine's rubber mounts, and the truck never stopped bobbing.
    const toCar = plain.filter((r) => [r.a, r.b].some((id) => defines.has(id)) && [r.a, r.b].some((id) => !defines.has(id) && !own.has(id)));
    const hangs = rows.some((r) => r.exhaust) && toCar.length > 0 && toCar.every((r) => typeof r.spring === 'number' && r.spring < HANGER_SPRING);
    for (const { a, b, spring } of plain) {
      if (typeof spring === 'number' && spring < WEAK_SPRING) continue;
      for (const [x, y] of [[a, b], [b, a]] as const) if (own.has(x) && (!defines.has(x) || hanging(x)) && !own.has(y) && !(hangs && defines.has(y))) held.add(x);
    }
  }
  return [...held].sort();
}

/** Every slot type a set of parts declares (the type/name column and allowTypes). */
export function declaredSlotTypes(parts: Iterable<JbeamObject>): Set<string> {
  const out = new Set<string>();
  for (const p of parts) {
    for (const key of ['slots', 'slots2'] as const) {
      const t = p[key];
      if (!Array.isArray(t) || !Array.isArray(t[0])) continue;
      const h = (t[0] as unknown[]).map(String);
      for (const row of t.slice(1)) {
        if (!Array.isArray(row)) continue;
        for (const col of ['type', 'name']) {
          const v = row[h.indexOf(col)];
          if (typeof v === 'string') out.add(v);
        }
        const allow = row[h.indexOf('allowTypes')];
        if (Array.isArray(allow)) for (const a of allow) if (typeof a === 'string') out.add(a);
      }
    }
  }
  return out;
}

/** The models a part tells others to use: the Vivace's rally suspension has "halfshaft_model_R_ICE": "vivace_halfshaft_R_rally" among its components. */
const modelsTold = (body: JbeamObject): string[] => (isJbeamObject(body.components) ? Object.entries(body.components).flatMap(([k, v]) => (/(^|_)(model|mesh)(_|$)/i.test(k) && typeof v === 'string' && !v.startsWith('$') ? [v] : [])) : []);

export function flexMeshes(body: JbeamObject): string[] {
  return [...(Array.isArray(body.flexbodies) ? body.flexbodies.slice(1).flatMap((row) => (Array.isArray(row) && typeof row[0] === 'string' ? namedMeshes(row[0]) : [])) : []), ...modelsTold(body)];
}

/** Meshes a part moves as props (pulleys, driveshafts, fans): lights have no mesh. */
export function propMeshes(body: JbeamObject): string[] {
  const t = body.props;
  if (!Array.isArray(t) || !Array.isArray(t[0])) return [];
  const col = t[0].map(String).indexOf('mesh');
  if (col < 0) return [];
  return t.slice(1).flatMap((row) => (Array.isArray(row) && typeof row[col] === 'string' && !/^(SPOTLIGHT|POINTLIGHT)$/.test(row[col]) ? namedMeshes(row[col]) : []));
}


export interface CarInfo {
  name: string;
  brand: string;
  type?: string;
  weight?: number;
}

/** One set ready to write: its files' contents, and the meshes its DAE needs. */
export interface SetPlan {
  kind: 'suspension' | 'engine' | 'gearbox' | 'panel';
  part: string;
  meshes: string[];
  /** What its plain materials look like before the game's are found. */
  shade: string;
  meshFile: string;
  files: { 'jbeam.json': string; 'anchors.json': string; 'held.json': string; 'options.json'?: string };
  /** set.json, less the logo. */
  set: Record<string, unknown>;
}

/**
 * A plan with the car's own parts that sit in slots of the game's wheels (its hubcaps): a choice for
 * that slot, with their models.
 */
export function withWheelExtras(plan: SetPlan, rows: readonly { slot: string; part: string }[], find: (name: string) => JbeamObject | undefined): SetPlan {
  const options = plan.files['options.json'] ? (JSON.parse(plan.files['options.json']) as SetOptions) : { slots: [], parts: {}, anchors: {} };
  const has = new Set(plan.set.parts as string[]);
  const extra = rows.filter((r, i) => !has.has(r.part) && find(r.part) && rows.findIndex((x) => x.part === r.part) === i);
  if (!extra.length) return plan;
  for (const { slot, part } of extra) {
    const body = find(part)!;
    options.parts[part] = body;
    if (isGameWheelPart(body)) options.ownWheels = [...new Set([...(options.ownWheels ?? []), part])];
    const row = options.slots.find((s) => s.slotType === slot);
    const alt = { part, title: partTitle(body, part) };
    if (row) {
      if (!row.alternatives.some((a) => a.part === part)) row.alternatives.push(alt);
    }
    else options.slots.push({ slotType: slot, title: /hubcap/i.test(slot) ? 'Hubcaps' : slot, default: '', alternatives: [alt] });
  }
  return { ...plan, meshes: [...new Set([...plan.meshes, ...extra.flatMap((r) => [...flexMeshes(find(r.part)!), ...propMeshes(find(r.part)!)])])], files: { ...plan.files, 'options.json': JSON.stringify(options) } };
}

/**
 * The complete suspensions, engines, gearboxes and panels of one car, as the game fits them (the
 * part and its slot defaults). `only` keeps it to these root parts.
 */
export function* planSets(vehicle: string, info: CarInfo, own: ReadonlyMap<string, JbeamObject>, commonParts: ReadonlyMap<string, JbeamObject>, only?: ReadonlySet<string>, /** What the car being copied has on. */ fitted?: ReadonlySet<string>): Generator<SetPlan> {
  const raw = (n: string) => own.get(n) ?? commonParts.get(n);
  // Which parts fit each slot type, to mend slot defaults the game's files get wrong.
  const bySlot = new Map<string, string[]>();
  for (const [name, body] of [...commonParts, ...own])
    for (const t of slotTypesOf(body)) {
      const list = bySlot.get(t);
      if (list) list.push(name);
      else bySlot.set(t, [name]);
    }
  const mended = new Map<string, JbeamObject>();
  const find = (n: string) => {
    const hit = mended.get(n);
    if (hit) return hit;
    const body = raw(n);
    if (!body) return undefined;
    const fixed = fittingDefaults(body, raw, (t) => bySlot.get(t) ?? []);
    mended.set(n, fixed);
    return fixed;
  };
  // What goes in: suspensions, engines and gearboxes that fit a slot the car or its engines declare.
  // Many are shared, in common: every engine, and the pickup's, Roamer's and van's axles.
  const roots: { kind: 'suspension' | 'engine' | 'gearbox' | 'panel'; part: string; parts: string[] }[] = [];
  const sharedSlots = new Set([...commonParts.values()].flatMap((b) => slotTypesOf(b)));
  const carSlots = declaredSlotTypes(own.values());
  const isSuspension = suspensionRoots([...commonParts.values(), ...own.values()], own.values());
  for (const [partName, body] of [...own, ...[...commonParts].filter(([n, b]) => !own.has(n) && carSlots.has(firstSlotType(b)))]) {
    const slotType = firstSlotType(body);
    const shared = !own.has(partName);
    // A set starts at the suspension itself (not a hub or subframe on its own).
    if (isSuspension(body)) roots.push({ kind: 'suspension', part: partName, parts: suspensionClosure(partName, find, 120, sharedSlots) });
    // Body panels (fork): the stock part alone; its own slots (glass, handles) stay the game's.
    else if (!shared && panelCategory(slotType) && flexMeshes(body).length) roots.push({ kind: 'panel', part: partName, parts: [partName] });
  }
  const pool = new Map([...commonParts, ...own]);
  // Landing gear and the like have motors too; they aren't engines.
  // Props (the cannon) run motors that aren't a car's engine.
  const isProp = info.type === 'Prop';
  const engines = isProp ? [] : [...pool].filter(([n, b]) => slotTypesOf(b).some((t) => carSlots.has(t)) && isEnginePart(b) && !/landing|winch|crane|ramp/i.test(`${n} ${partTitle(b, n)}`));
  for (const [name] of engines) roots.push({ kind: 'engine', part: name, parts: engineClosure(name, find) });
  const engineSlots = declaredSlotTypes(engines.map(([, b]) => b));
  for (const [name, b] of pool) {
    if (!isProp && slotTypesOf(b).some((t) => carSlots.has(t) || engineSlots.has(t)) && isGearboxPart(b)) {
      roots.push({ kind: 'gearbox', part: name, parts: partClosure(name, find, (x) => slotTypesOf(x).some((t) => /^wheel|^tire/i.test(t))) });
    }
  }

  // Every node the car and its engines define, so a set's attachments can be placed.
  const vehicleNodes = new Map<string, V3>();
  const engineParts = engines.flatMap(([n]) => engineClosure(n, find).map((p) => find(p)!));
  // The car's own parts only: shared parts (hubs, wheels) stay the game's in a mod too, so their
  // nodes must not be pinned to the new car's body. A node a part uses that the car doesn't have
  // (the Barstow's exhaust names rs1l) is the game's own leftover: it drops that beam on the stock car too.
  // Where a node is defined more than once, the car as the game ships it says where it is: its
  // main part and the defaults of its slots, all the way down. A stretched or long-bed frame names
  // the same nodes further back (the Grand Marshal's limousine frame, 2.5 m), and read first it put
  // a suspension's mounting points behind the car, where they tore the tail off at spawn.
  for (const body of stockFirst(own, find, engineParts)) for (const [id, pos] of definedNodes(body)) if (!vehicleNodes.has(id)) vehicleNodes.set(id, pos);

  const seen = new Set<string>();
  for (const { kind, part: partName, parts } of roots) {
    if (only && !only.has(partName)) continue;
    const body = find(partName)!;
    const slotType = firstSlotType(body);
    // Prop meshes too: without them the set's driveshaft and pulleys were missing in the game.
    const meshes = [...new Set(parts.flatMap((p) => [...flexMeshes(find(p)!), ...propMeshes(find(p)!)]))];
    // Suspensions that look the same are one, unless they're built differently (the 200BX's drift rear end on the standard one's arms).
    const built = kind === 'suspension' ? JSON.stringify({ ...body, information: null, slotType: null }) : partName;
    const key = `${kind}:${meshes.sort().join('|')}:${built}`;
    if (!meshes.length || seen.has(key)) continue;
    seen.add(key);
    const title = partTitle(body, partName);
    const closure = Object.fromEntries(parts.map((p) => [p, withoutDeadDefaults(find(p)!, find)]));
    // A mesh's material swapped for a name that is no material but a glow map entry of the car's
    // main part (each of the Scintilla's brake discs glows on its own): the entry comes along on
    // the set's first part, or the game finds nothing by that name and paints the disc orange.
    const glows = borrowedGlows(closure, own);
    if (Object.keys(glows).length) closure[partName] = { ...closure[partName]!, glowMap: { ...(isJbeamObject(closure[partName]!.glowMap) ? closure[partName]!.glowMap : {}), ...glows } };
    const category = categoryOf(slotType);
    const axle = kind !== 'suspension' ? 'any' : category === 'Front Suspension' ? 'front' : category === 'Rear Suspension' ? 'rear' : /_F(_|$)/.test(slotType) ? 'front' : /_R(_|$)/.test(slotType) ? 'rear' : 'any';
    const engine = kind === 'engine' ? engineSpecs(body, Object.values(closure), title) : undefined;
    const gearbox = kind === 'gearbox' ? gearboxSpecs(body) : undefined;
    const type = kind === 'suspension' ? suspensionType(`${title} ${parts.join(' ')} ${meshes.join(' ')}`) : kind === 'panel' ? (panelCategory(slotType) ?? 'Panel') : engine ? engine.layout : gearbox!.kind;
    const meshFile = `${vehicle}_${safe(partName)}.dae`;
    // The game's other parts for the set's slots (brakes, racks, turbos…), offered as choices.
    // The tyre the game fits to it: down its slots' defaults (wheel, then tyre), the first with a size.
    const tyre = kind === 'suspension' ? (partClosure(partName, find, () => false, 400).map((p) => tyreOf(find(p)!)).find((t) => t !== null) ?? null) : null;
    const options = findOptions(parts, find, pool, undefined, fitted);
    // The models of those choices come too, or one that's fitted is in the car with nothing to see.
    // Not wheels and tyres: the game's own fit every car.
    const wheelSlot = /^(wheel|tire|hubcap|trimring|wheeldata)/i;
    const ownWheels = [...parts, ...Object.keys(options.parts)].filter((p) => own.has(p) && isGameWheelPart(find(p)));
    const optional = Object.entries(options.parts).filter(([n, b]) => ownWheels.includes(n) || (!isGameWheelPart(b) && !slotTypesOf(b).some((t) => wheelSlot.test(t)))).flatMap(([, b]) => [...flexMeshes(b), ...propMeshes(b)]);
    const set = {
      version: 1,
      cut: HELD_RULE,
      kind,
      vehicle,
      vehicleName: info.name,
      ...(info.type ? { vehicleType: info.type } : {}),
      ...(info.weight ? { vehicleWeight: info.weight } : {}),
      ...(tyre ? { tyre } : {}),
      brand: info.brand || 'Other',
      axle,
      type,
      name: title,
      part: partName,
      slotType,
      parts,
      mesh: meshFile,
      ...(engine ? { engine } : {}),
      ...(gearbox ? { gearbox } : {}),
    };
    yield {
      kind,
      part: partName,
      meshes: [...new Set([...meshes, ...optional])],
      shade: kind === 'suspension' ? '0.5 0.5 0.52' : kind === 'panel' ? '0.62 0.63 0.66' : '0.32 0.33 0.35',
      meshFile,
      files: {
        'jbeam.json': JSON.stringify(closure, null, 1),
        'anchors.json': JSON.stringify(externalNodeRefs(closure, vehicleNodes)),
        'held.json': JSON.stringify(heldByBody(closure, own)),
        ...(options.slots.length ? { 'options.json': JSON.stringify({ ...options, anchors: externalNodeRefs(options.parts, vehicleNodes), ...(ownWheels.length ? { ownWheels } : {}) }) } : {}),
      },
      set,
    };
  }
}

/** The DAEs a set's meshes are in, for subsetDae. */
export function meshSources(meshes: readonly string[], locate: (mesh: string) => DaeDoc | undefined): { doc: DaeDoc; names: string[] }[] {
  const sources: { doc: DaeDoc; names: string[] }[] = [];
  for (const mesh of meshes) {
    const doc = locate(mesh);
    if (!doc) continue;
    const s = sources.find((x) => x.doc === doc);
    if (s) s.names.push(mesh);
    else sources.push({ doc, names: [mesh] });
  }
  return sources;
}
