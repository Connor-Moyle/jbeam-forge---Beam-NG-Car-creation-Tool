import type { Part, Project, RowOptions, StructBeam, StructNode, StructTri, TuningVar, PowertrainEdits } from '../project/schema';
import { RESERVED } from '../jbeam/properties';
import { linkedAction, triggerCorners, type Trigger } from '../triggers/schema';
import { SHELL_KINDS, type TaxonomyEntry } from '../taxonomy/schema';
import { isJbeamObject, type JbeamObject, type JbeamValue } from '../jbeam/parse';
import { serializeJbeam, JbeamComment, type WritableObject, type WritableValue } from '../jbeam/serialize';
import { closeTable, readTable, writeTable, type WritableRecord } from '../jbeam/tables';
import { materialDefaults, partPrice } from '../parts/materials';
import { ATTACHMENT_VALUES, BEAM_PRESET_VALUES, type BeamPresetId, type BeamValues } from '../proxy/presets';
import { partRole, partSettings, swapSafeParentNodes } from '../proxy/generate';
import { placeRefNodes, refLean } from '../proxy/derive';
import { beamPhysics, DEFORM_LIMIT_EXPANSION } from '../proxy/beamValues';
import { couplerOf, type Hinge, type LatchSaid } from '../hinges/schema';
import { hingeIds } from '../hinges/build';
import { limiterBound } from '../hinges/geometry';
import { checkStrap, closingPush, openingPush, popPrecompression, pushPair, strutValues } from '../hinges/struts';
import { bakeSlotOffsets } from '../suspension/slotPlaces';
import { definedNodes, definedWeights, GAME_BOLT, scaleSteering, setGroups, standIns, transplantSuspension } from '../suspension/transplant';
import { trackChange } from '../suspension/track';
import type { M } from '../mesh/meshEdit';
import { blockNodes } from '../powertrain/placement';
import { firstSlotType } from '../jbeam/slots';
import { nodesBlockingHinges, nodesTouchingOtherParts, restOfTrim } from './contact';
import { applyDrivelineEdits } from '../powertrain/driveline';
import { exportableProps, propRow, PROPS_HEADER } from '../props/props';
import type { PartScripts } from '../lua/export';
import { allFitted, fittedGroups } from '../project/fittings';
import { applyAlternate, applyDrivetrainToAxle, applyDrivetrainToGearbox, DEFAULT_DRIVETRAIN, joinOtherGearbox, planAlternate, planDrivetrain, renameClashingNames, systemDevices } from '../powertrain/drivetrain';
import { camerasInternalSection } from '../cameras/cameras';
import { ownOccupantSlot, seatIds, seatOccupantSlot, type Hand } from './occupants';
import { applyChoices, type SetChoices, type SetOptions } from '../suspension/options';
import { latchEvents, latchKindOf, resolveBlendTexts } from '../sound/blend';
import { buildFeatureParts } from './features';
import type { Hydro } from '../hydros/schema';
import { AUTO_AERO, partAero } from '../aero/aero';
import { applyPowertrainEdits } from '../powertrain/edits';
import { engineRevRange, fitShiftingToEngine, type RevRange } from '../powertrain/shiftFit';
import { heaviestPerNode, PHYSICS_DT, softenedValue, stabilise, type StabiliseBeam } from '../proxy/stability';
import { setWheels } from '../suspension/wheels';
import { drawFrom, mainAdditions, ownStorages } from './drivable';
import { movedMeshes, nameInModel, withExportedMeshes } from '../systems/meshes';
import { basesFirst, mergeSection, overrideParts, OWN_EDITORS, presentSections, renameInSections, withoutUsed } from '../systems/sections';

/**
 * Project → jbeam parts (SPEC §4.15), in the verified 0.39 format
 * (docs/beamng-vehicle-layout.md, docs/proxy-generation.md):
 *
 *   <slug>            main part: slotType "main", slots2 with the body as a coreSlot
 *   <part name>       one part per project part; slotType = its slot (the base part's name, shared by variants)
 *                     information · slotType · slots2 (children) · flexbodies · nodes · beams · triangles
 *                     (+ refNodes / cameraExternal on the body)
 *
 * Node groups are per *slot*, so parts riding on a slot keep working whichever variant is installed.
 */

type Doc = Pick<Project, 'meta' | 'parts' | 'assignments' | 'ignoredMeshes' | 'nodes' | 'beams' | 'tris' | 'proxy' | 'hinges'> & Partial<Pick<Project, 'systems' | 'axles' | 'sources' | 'powertrain' | 'variables' | 'features' | 'props' | 'cameras' | 'triggers' | 'hydros' | 'meshOptions'>>;

export interface TaxonomyLookup {
  entry(id: string): TaxonomyEntry | undefined;
}

export interface JbeamExportOptions {
  /** meshKey → exported DAE node name (only exported meshes). */
  meshNames: ReadonlyMap<string, string>;
  author: string;
  /** Exported mesh name → its materials (as exported), for glass that shatters. */
  meshMaterials?: ReadonlyMap<string, readonly string[]>;
  /** Lights: material → signal and on/off materials, on the main part. */
  /** Glass materials with a cracked twin in the mod; without this, all of them. */
  glassMaterials?: ReadonlySet<string>;
  glowMap?: Readonly<Record<string, { simpleFunction: JbeamValue; off: string; on: string }>>;
  /** Fitted suspensions' jbeam (by catalogue set id), brought over into the mod. */
  suspensions?: Readonly<Record<string, SuspensionSetData>>;
  /** meshKey → the matrix of what the user did to that mesh of a fitted set (its own move, turn or resize, with its track move); the set's nodes follow. */
  meshTransforms?: ReadonlyMap<string, M>;
  /**
   * By fitting (its sourceId): the game's wheel and tyre parts an axle beyond the first of its end
   * carries as its own copies (ownWheelFittings), so two axles of one end can't clash in the game.
   */
  wheelParts?: Readonly<Record<string, Readonly<Record<string, JbeamObject>>>>;
  /** Vehicle scripts' controller rows and sections, by carrier part id. */
  scripts?: ReadonlyMap<string, PartScripts>;
  /** Told how the car was kept stable at the game's physics rate. */
  onStability?: (r: { softened: number; addedKg: number; heavier: number }) => void;
}

/** The share of its weight the car's own engine model keeps once a game engine does the work in its place. */
const SHELL_WEIGHT = 0.12;
/** A game part's name as a file's: some have a slash in them (the Percheron's tire_F_385/55), which made a folder. */
const fileNameOf = (part: string) => part.replace(/[^\w.+-]+/g, '_');
/** Round a fitted wheel's axle, the reach within which the car's own nodes don't collide with the car (m): out from the axle, and to each side. */
const WHEEL_ZONE_RADIUS = 0.5;
const WHEEL_ZONE_SIDE = 0.22;
/** A fitted wheel's hub node, made by the game. */
const WHEEL_NODE = /^[fr]w\d*(l|ll|r|rr)$/;
/** Beams' spring (N/m, all together) below which a real car's node is no place to bolt anything to. */
const MOUNT_HOLD = 10_000_000;

/** How a beam's values were eased so the car holds together at 2000 Hz. */
interface Softening {
  beams: Map<StructBeam, { k: number; c: number }>;
  weights: Map<string, number>;
  /** Rams, eased like the beams. */
  rams: Map<Hydro, { k: number; c: number }>;
  /** What each node weighs in the exported car (kg). */
  weightOf: (id: string) => number | undefined;
}

export interface SuspensionSetData {
  /** `parts` as they came, before what their slots do to them was worked into them (slotPlaces.ts). */
  raw?: Record<string, JbeamObject>;
  parts: Record<string, JbeamObject>;
  anchors: Record<string, [number, number, number]>;
  root: string;
  /** The game's other parts for its slots (absent for sets cut before 0.12). */
  options?: SetOptions;
  /** Its own nodes its car's body also held: bolted to the new body (absent for sets cut before 0.16). */
  held?: string[];
}

/** A part's slots: type and default (both slot table formats). */
function slotDefaultsOf(part: JbeamObject): { type: string; def: string }[] {
  const out: { type: string; def: string }[] = [];
  for (const key of ['slots', 'slots2'] as const) {
    const t = part[key];
    if (!Array.isArray(t) || !Array.isArray(t[0])) continue;
    const h = (t[0]).map(String);
    const typeCol = h.includes('name') ? h.indexOf('name') : h.indexOf('type');
    const defCol = h.indexOf('default');
    for (const row of t.slice(1)) if (Array.isArray(row) && typeof row[typeCol] === 'string') out.push({ type: row[typeCol], def: typeof row[defCol] === 'string' ? (row[defCol]) : '' });
  }
  return out;
}

/** Whether the export writes a part's own nodes (only parts in the 'own' role do). */
export function nodesExported(doc: Pick<Project, 'parts' | 'proxy'>, tax: TaxonomyLookup): (partId: string) => boolean {
  const byId = new Map(doc.parts.map((p) => [p.id, p]));
  return (partId) => {
    const part = byId.get(partId);
    const entry = part && tax.entry(part.taxonomyId);
    return !!part && !!entry && partRole(entry, partSettings(doc, part, entry)) === 'own';
  };
}

/** Parts standing in for a fitted suspension, engine or gearbox (replaced by the game's jbeam on export). */
export const SET_KINDS: ReadonlySet<string> = new Set(['suspension_set', 'engine_set', 'gearbox_set']);

/**
 * A part with nothing left in it: every mesh it had was ignored (a car's own wheels, stand-ins for
 * placing the axles) and it has no structure. It is left out of the mod and its configurations.
 */
export function isEmptyPart(doc: Pick<Project, 'parts' | 'nodes'> & Partial<Pick<Project, 'assignments' | 'ignoredMeshes'>>, part: Pick<Part, 'id'>, depth = 0): boolean {
  const ignored = new Set(doc.ignoredMeshes ?? []);
  if (Object.entries(doc.assignments ?? {}).some(([k, id]) => id === part.id && !ignored.has(k))) return false;
  if (doc.nodes.some((n) => n.partId === part.id)) return false;
  // A part that holds others with something in them (a body with nothing assigned yet) is kept: they hang on its slot.
  return depth > 16 || !doc.parts.some((p) => (p.parentPartId === part.id || p.variantOf === part.id) && !isEmptyPart(doc, p, depth + 1));
}

/** Axle tags for part and node names: F, R, R2, R3… */
/** The car's engine slot: every engine fits it. */
export const engineSlotType = (slug: string) => `${slug}_E_engine`;

/** Tag of the n-th engine (0 = the default one): E, E2, E3… (part name prefixes). */
export const engineTag = (n: number) => (n ? `E${n + 1}` : 'E');

/**
 * Each engine's tag in part names, by source id. An engine keeps the tag it
 * was given (so reordering engines doesn't rename their parts and break
 * saved configurations); untagged ones (older projects) take their
 * position's tag, or the next free one.
 */
export function engineTags(pt: { engine: { sourceId: string; tag?: string | undefined } | null; alternates?: readonly { sourceId: string; tag?: string | undefined }[] | undefined } | undefined): Map<string, string> {
  const out = new Map<string, string>();
  if (!pt?.engine) return out;
  const all = [pt.engine, ...(pt.alternates ?? [])];
  const used = new Set(all.flatMap((e) => (e.tag ? [e.tag] : [])));
  for (const e of all) if (e.tag) out.set(e.sourceId, e.tag);
  all.forEach((e, n) => {
    if (out.has(e.sourceId)) return;
    let tag = engineTag(n);
    for (let k = n; used.has(tag); k++) tag = engineTag(k + 1);
    used.add(tag);
    out.set(e.sourceId, tag);
  });
  return out;
}

/** Each gearbox's tag in exported part names: the first one's is G, the others' G2, G3… (kept once given, like an engine's). */
export function gearboxTags(pt: { gearbox: { sourceId: string; tag?: string | undefined } | null; gearboxes?: readonly { sourceId: string; tag?: string | undefined }[] | undefined } | undefined): Map<string, string> {
  const named = engineTags(pt && { engine: pt.gearbox, alternates: pt.gearboxes });
  return new Map([...named].map(([id, tag]) => [id, tag.replace(/^E/, 'G')]));
}

/** The slot a car's gearboxes share when it offers more than one. */
export const gearboxSlotType = (slug: string): string => `${slug}_gearbox`;

export function axleTag(i: number): string {
  return i === 0 ? 'F' : i === 1 ? 'R' : `R${i}`;
}

/** Each of an axle's suspensions' tag in exported part names: the fitted one's is the axle's (F, R); the alternates' are F2, F3… (kept once given). */
export function axleTags(axle: { fitted: { sourceId: string; tag?: string | undefined } | null; alternates?: readonly { sourceId: string; tag?: string | undefined }[] | undefined }, i: number): Map<string, string> {
  const out = new Map<string, string>();
  if (!axle.fitted) return out;
  out.set(axle.fitted.sourceId, axleTag(i));
  const used = new Set([axleTag(i), ...(axle.alternates ?? []).flatMap((a) => (a.tag ? [a.tag] : []))]);
  for (const a of axle.alternates ?? []) if (a.tag) out.set(a.sourceId, a.tag);
  (axle.alternates ?? []).forEach((a, n) => {
    if (out.has(a.sourceId)) return;
    let tag = `${axleTag(i)}${n + 2}`;
    for (let k = n + 2; used.has(tag); k++) tag = `${axleTag(i)}${k + 1}`;
    used.add(tag);
    out.set(a.sourceId, tag);
  });
  return out;
}

export interface JbeamFile {
  /** File name inside vehicles/<slug>/. */
  file: string;
  part: string;
  text: string;
  /** For a fitted set's parts: the model they came in with, and whether this is the set's root part. */
  source?: { id: string; root: boolean; /** Of the car itself, where the game has it: what it says twice, the game says twice. */ asInGame?: true };
}

export const GROUND_MODEL: Record<string, string> = { '|NM_METAL': 'metal', '|NM_PLASTIC': 'plastic', '|NM_GLASS': 'glass', '|NM_RUBBER': 'rubber' };

export function slotTypeOf(parts: readonly Part[], part: Part): string {
  const base = part.variantOf ? parts.find((p) => p.id === part.variantOf) : undefined;
  return (base ?? part).name;
}

/** The body: the root-kind base part (the taxonomy root), else the first top-level base part. */
export function bodyPart(doc: Pick<Doc, 'parts'>, tax: TaxonomyLookup): Part | undefined {
  const bases = doc.parts.filter((p) => !p.variantOf);
  // A truck has no body shell: its frame (or cab) carries the car.
  return bases.find((p) => tax.entry(p.taxonomyId)?.parent === null) ?? [...SHELL_KINDS].reverse().map((k) => bases.find((p) => p.taxonomyId === k)).find(Boolean) ?? bases.find((p) => !p.parentPartId);
}

/**
 * The node group a part's flexbodies bind to: its own slot when it has nodes,
 * otherwise the nearest ancestor slot that has nodes (riders, suspension parts until Phase 10).
 */
export function flexGroupOf(doc: Doc, part: Part): string | null {
  const byId = new Map(doc.parts.map((p) => [p.id, p]));
  const slotsWithNodes = new Set<string>();
  for (const n of doc.nodes) {
    const owner = byId.get(n.partId);
    if (owner) slotsWithNodes.add(slotTypeOf(doc.parts, owner));
  }
  for (let cur: Part | undefined = part, guard = 0; cur && guard < 64; cur = cur.parentPartId ? byId.get(cur.parentPartId) : undefined, guard++) {
    const slot = slotTypeOf(doc.parts, cur);
    // The part's own slot counts only when it has nodes itself: another option for the same slot (a variant) is
    // never installed with it, so the group its nodes make wouldn't be there.
    if (cur === part ? doc.nodes.some((n) => n.partId === part.id) : slotsWithNodes.has(slot)) return slot;
  }
  return null;
}

/**
 * Can these nodes carry a mesh? The game fits each vertex to a node and two more that aren't in
 * line with it, so a flexbody group needs three nodes not all on one line, and past three more than
 * one off it: the Covet's dashboard, four nodes in a row and one above, still had no frame in the game.
 */
export function holdsMesh(points: readonly (readonly [number, number, number])[]): boolean {
  if (points.length < 3) return false;
  let a = points[0]!;
  let b = a;
  let far = 0;
  for (const p of points) {
    const d = Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]);
    if (d > far) [far, b] = [d, p];
  }
  if (far < 0.02) return false;
  a = b;
  far = 0;
  for (const p of points) {
    const d = Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]);
    if (d > far) [far, b] = [d, p];
  }
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
  const len = Math.hypot(...ab);
  const off = points.filter((p) => {
    const ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]] as const;
    const cross = Math.hypot(ap[1] * ab[2] - ap[2] * ab[1], ap[2] * ab[0] - ap[0] * ab[2], ap[0] * ab[1] - ap[1] * ab[0]);
    return cross / len > 0.02;
  }).length;
  return off >= (points.length > 3 ? 2 : 1);
}

/**
 * The groups a part's meshes bind to: its group, and when those nodes can't carry a mesh (a door
 * glass on its two runner nodes), the groups of the parts above it too until they can.
 */
export function flexGroupsOf(doc: Doc, part: Part, group: string): string[] {
  const byId = new Map(doc.parts.map((p) => [p.id, p]));
  const slotOfNode = (partId: string) => {
    const p = byId.get(partId);
    return p ? slotTypeOf(doc.parts, p) : null;
  };
  const nodesOf = (slot: string) => doc.nodes.filter((n) => slotOfNode(n.partId) === slot && n.options?.group !== '').map((n) => n.pos);
  const groups = [group];
  const points = nodesOf(group);
  for (let cur = part.parentPartId ? byId.get(part.parentPartId) : undefined, guard = 0; cur && !holdsMesh(points) && guard < 64; cur = cur.parentPartId ? byId.get(cur.parentPartId) : undefined, guard++) {
    const slot = slotTypeOf(doc.parts, cur);
    if (groups.includes(slot)) continue;
    const more = nodesOf(slot);
    if (!more.length) continue;
    groups.push(slot);
    points.push(...more);
  }
  return groups;
}

function num(n: number): number {
  const r = Math.round(n * 1e4) / 1e4;
  return r === 0 ? 0 : r; // never write -0
}

/** Readable order: by number, then centre / l / r (b1, b1l, b1r, b2, …). */
function nodeOrder(a: StructNode, b: StructNode): number {
  const parse = (id: string) => {
    const m = id.match(/^(.*?)(\d+)(l|r)?$/);
    return m ? { stem: m[1]!, n: Number(m[2]), side: m[3] === 'l' ? 1 : m[3] === 'r' ? 2 : 0 } : { stem: id, n: 0, side: 0 };
  };
  const x = parse(a.id);
  const y = parse(b.id);
  return x.stem.localeCompare(y.stem) || x.n - y.n || x.side - y.side;
}

/** A row's hand-set properties (JBeam workspace), without the ones JBeam Forge writes itself. */
function rowOptions(options: RowOptions | undefined, target: keyof typeof RESERVED): JbeamObject | undefined {
  if (!options) return undefined;
  const out: JbeamObject = {};
  for (const [k, v] of Object.entries(options)) {
    if (RESERVED[target].includes(k)) continue;
    // An L-beam bends about a third point: without one the game can't make it, so it's a plain beam.
    if (target === 'beam' && k === 'id3') out['id3:'] = v;
    else if (target !== 'beam' || v !== '|LBEAM' || options.id3) out[k] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

/** They're written on the row itself ("…, {"collision": false}]"), so the rows after it are untouched. */
function inline(options: RowOptions | undefined, target: keyof typeof RESERVED): { inlineOptions?: JbeamObject } {
  const own = rowOptions(options, target);
  return own ? { inlineOptions: own } : {};
}

function beamOptions(v: BeamValues): JbeamObject {
  return { beamSpring: v.beamSpring, beamDamp: v.beamDamp, beamDeform: v.beamDeform, beamStrength: v.beamStrength ?? 'FLT_MAX' };
}

/** Settings adjustable in game: jbeam variable names, by setting. */
type PartVars = Partial<Record<TuningVar['setting'], string>>;

/** "$=12.5*$hood_mass": a value scaled by a tuning variable (or the plain value). */
function scaled(value: number, variable: string | undefined): JbeamValue {
  return variable ? `$=${num(value)}*${variable}` : value;
}

export function variableName(part: Pick<Part, 'name'>, setting: TuningVar['setting']): string {
  return `$${part.name.replace(/[^A-Za-z0-9_]/g, '_')}_${setting}`;
}

const SETTING_TEXT: Record<TuningVar['setting'], { title: string; description: string }> = {
  mass: { title: 'Weight', description: 'Scales the part’s weight' },
  stiffness: { title: 'Stiffness', description: 'Scales how stiff the part’s structure is' },
  strength: { title: 'Strength', description: 'Scales how much it takes to bend or break the part' },
  downforce: { title: 'Downforce', description: 'Scales the downforce it makes (angle of attack)' },
};

/**
 * Aero parts: lift on their upward-facing triangles (the game's wings are a
 * single upward-facing surface, found by the normals of the stock sunburst2
 * spoilers), drag on all of them. Values from the stock parts.
 */
/** The kinds that catch air, with the game's values (shared/aero/aero.ts). */
export const AERO = AUTO_AERO;

function variablesSection(part: Part, vars: readonly TuningVar[]): WritableValue[] {
  return [
    ['name', 'type', 'unit', 'category', 'default', 'min', 'max', 'title', 'description'],
    ...vars.map((v) => [variableName(part, v.setting), 'range', 'x', part.displayName, num(v.default), num(v.min), num(v.max), SETTING_TEXT[v.setting].title, SETTING_TEXT[v.setting].description, { stepDis: 0.01 }] as WritableValue[]),
  ];
}

/**
 * A point's groups: those it was given, then its part's (what the part's meshes hang on); '' is none at all.
 * Always a list: the game drops a group given as plain text when no mesh uses it, and a point without one
 * collides with the very panel it sits in (the ETK I's rear window was pushed out as the car spawned).
 */
function groupsOf(options: RowOptions | undefined, own: string): JbeamValue {
  const said = options?.group;
  if (said === undefined) return own;
  const names = (Array.isArray(said) ? said : [String(said)]).filter(Boolean);
  return names.length ? [...new Set([...names, own])] : '';
}

function withoutGroup(options: RowOptions | undefined): RowOptions {
  return Object.fromEntries(Object.entries(options ?? {}).filter(([k]) => k !== 'group'));
}

function nodesSection(nodes: readonly StructNode[], group: string, preset: BeamPresetId, vars: PartVars = {}, soft?: Softening, touching?: ReadonlySet<string>): WritableValue[] {
  const p = BEAM_PRESET_VALUES[preset];
  const records: WritableRecord[] = [...nodes].sort(nodeOrder).map((n) => ({
    values: { id: n.id, posX: num(n.pos[0]), posY: num(n.pos[1]), posZ: num(n.pos[2]) },
    // A node that starts against another part's surface stays out of self-collision (contact.ts).
    options: { nodeMaterial: p.nodeMaterial, frictionCoef: 0.5, collision: true, selfCollision: !touching?.has(n.id), group: groupsOf(n.options, group), nodeWeight: scaled(soft?.weights.get(n.id) ?? n.weight, vars.mass), ...rowOptions(withoutGroup(n.options), 'node') },
    ...inline(n.options?.group ? withoutGroup(n.options) : n.options, 'node'),
  }));
  const table = writeTable(['id', 'posX', 'posY', 'posZ'], records, { resetValues: { group: '' } });
  return closeTable([...table, { group: '' }], { collision: true, selfCollision: false });
}

/** What a table's headings leave running on, ended: rows of ours put after it take none of it. */
function endsHere(table: readonly JbeamValue[]): JbeamValue[] {
  const ended: JbeamObject = {};
  for (const row of table.slice(1)) if (isJbeamObject(row)) for (const k of Object.keys(row)) ended[k] = k === 'staticCollision';
  return Object.keys(ended).length ? [ended] : [];
}

/** Glass shatters: its beams deforming past a little trigger its flexbodies to swap to the damaged material. */
export const glassBreakGroup = (part: Pick<Part, 'name'>) => `${part.name}_break`;
export const damagedMaterialName = (name: string) => `${name}_dmg`;

/** What a game car's beam says under a heading, and what it is when it says nothing: none of it may run on from the row before. */
const SAID_ABOVE: Readonly<Record<string, JbeamValue>> = { beamType: '|NORMAL', beamPrecompression: 1, breakGroup: '', breakGroupType: 0, deformGroup: '', deformationTriggerRatio: '', deformLimitExpansion: '' };
const FORCES = ['beamSpring', 'beamDamp', 'beamDeform', 'beamStrength'] as const;

function beamsSection(part: Part, beams: readonly StructBeam[], preset: BeamPresetId, attachStyle: keyof typeof ATTACHMENT_VALUES, hinge: Hinge | undefined, pos: (id: string) => [number, number, number] | undefined, vars: PartVars = {}, glass = false, soft?: Softening, shell = false, lifted: readonly StructNode[] = [], asInGame?: (id: string) => boolean): WritableValue[] {
  const a = ATTACHMENT_VALUES[attachStyle];
  const common = { beamType: '|NORMAL', beamPrecompression: 1, deformLimitExpansion: DEFORM_LIMIT_EXPANSION };
  const order = { edge: 0, brace: 1, attach: 2, mount: 3, hinge: 4, limit: 5, support: 6, popopen: 7, strut: 8 } as const;
  const struts = beams.filter((b) => b.kind === 'strut').length;
  // Eased beams sit together within their kind, so their values are written once.
  const ease = (b: StructBeam) => soft?.beams.get(b)?.k ?? 1;
  // A beam between two nodes in the same place (a hinge pivot landing on a panel node) holds nothing
  // and the game warns about it ("zero size beam"): left out.
  const zero = (b: StructBeam) => {
    const p = pos(b.id1);
    const q = pos(b.id2);
    return !!p && !!q && Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 0.001;
  };
  const sorted = beams.filter((b) => !zero(b)).sort((x, y) => order[x.kind] - order[y.kind] || ease(y) - ease(x));
  const records: WritableRecord[] = sorted.map((b) => {
    const values = { 'id1:': b.id1, 'id2:': b.id2 };
    // A game car's beam, by what the game said it is. Under this program's own headings a door's beams all
    // took one break group, and the first to break let both doors go.
    const said = b.options;
    if (said && asInGame?.(b.id1) && asInGame(b.id2) && FORCES.every((k) => said[k] !== undefined)) {
      const own = rowOptions(said, 'beam') ?? {};
      const above = (k: string) => k in SAID_ABOVE || (FORCES as readonly string[]).includes(k);
      const rest = Object.fromEntries(Object.entries(own).filter(([k]) => !above(k)));
      return { values, options: { ...SAID_ABOVE, ...own }, ...(Object.keys(rest).length ? { inlineOptions: rest } : {}) };
    }
    // The limiter's bound comes from the opening angle and where its two ends are.
    const p1 = pos(b.id1);
    const p2 = pos(b.id2);
    const bound = b.kind === 'limit' && hinge && p1 && p2 ? limiterBound(p1, p2, hinge.axis, hinge.openAngle * hinge.direction) : 1;
    const v = beamPhysics(b.kind, preset, attachStyle, part.name, hinge, bound);
    if (b.kind === 'strut' && hinge && p1 && p2) {
      const strut = strutValues(hinge, lifted, p1, p2, struts);
      v.beamSpring = strut.spring;
      v.precompression = strut.precompression;
    }
    if (b.kind === 'limit' && hinge && p1 && p2) v.beamDamp = Math.max(v.beamDamp, checkStrap(hinge, p1, p2, openingPush(hinge, lifted)));
    // An end stop's damping is felt all at once when the door gets there: no more than its lighter end holds.
    if (v.limitDamp) {
      const lightest = Math.min(soft?.weightOf(b.id1) ?? Infinity, soft?.weightOf(b.id2) ?? Infinity);
      v.limitDamp = Math.min(v.limitDamp, Math.floor((STOP_DAMP_RATIO * lightest) / PHYSICS_DT));
    }
    if (b.kind === 'popopen' && p1 && p2) v.precompression = popPrecompression(p1, p2);
    const special: JbeamObject = v.beamType
      ? {
          beamType: `|${v.beamType}`,
          beamPrecompression: v.precompression ?? 1,
          beamLongBound: num(v.longBound ?? 1),
          beamShortBound: num(v.shortBound ?? 1),
          beamLimitSpring: v.limitSpring ?? 0,
          beamLimitDamp: v.limitDamp ?? 0,
          breakGroupType: v.breakGroupType ?? 0,
        }
      : {};
    const eased = soft?.beams.get(b);
    const options: JbeamObject = { ...common, ...beamOptions(eased ? { ...v, beamSpring: softenedValue(v.beamSpring, eased.k), beamDamp: softenedValue(v.beamDamp, eased.c) } : v), ...(v.breakGroup ? { breakGroup: v.breakGroup } : {}), ...special };
    // The part's own structure (skin and bracing) follows its in-game stiffness and strength.
    if (glass && (b.kind === 'edge' || b.kind === 'brace')) {
      options.deformGroup = glassBreakGroup(part);
      options.deformationTriggerRatio = 0.02;
    }
    // A shell's nodes are a fraction of the block's weight, and its beams are eased by as much: an
    // engine block's 6 MN/m beams between 4 kg nodes shook until they bent (31 mm, on every car).
    if (shell && (b.kind === 'edge' || b.kind === 'brace')) {
      for (const key of ['beamSpring', 'beamDamp', 'beamDeform'] as const) if (typeof options[key] === 'number') options[key] = Math.round(options[key] * SHELL_WEIGHT);
    }
    if (b.kind === 'edge' || b.kind === 'brace') {
      if (vars.stiffness && typeof options.beamSpring === 'number') options.beamSpring = scaled(options.beamSpring, vars.stiffness);
      if (vars.strength && typeof options.beamDeform === 'number') options.beamDeform = scaled(options.beamDeform, vars.strength);
      if (vars.strength && typeof options.beamStrength === 'number') options.beamStrength = scaled(options.beamStrength, vars.strength);
    }
    return { values, options: { ...options, ...rowOptions(b.options, 'beam') }, ...inline(b.options, 'beam') };
  });
  const comments = new Map<number, string>();
  const firstBrace = sorted.findIndex((b) => b.kind === 'brace');
  const firstAttach = sorted.findIndex((b) => b.kind === 'attach');
  const firstHinge = sorted.findIndex((b) => b.kind === 'mount' || b.kind === 'hinge');
  const firstLimit = sorted.findIndex((b) => b.kind === 'limit');
  const firstSeal = sorted.findIndex((b) => b.kind === 'support');
  const firstPop = sorted.findIndex((b) => b.kind === 'popopen');
  const firstStrut = sorted.findIndex((b) => b.kind === 'strut');
  if (sorted.length) comments.set(0, 'skin');
  if (firstBrace > 0) comments.set(firstBrace, 'bracing');
  if (firstAttach >= 0) comments.set(firstAttach, `attachment to parent (${a.label.toLowerCase()})`);
  if (firstHinge >= 0) comments.set(firstHinge, 'hinge');
  if (firstLimit >= 0) comments.set(firstLimit, `opening limit (${hinge?.openAngle ?? '?'}°)`);
  if (firstSeal >= 0) comments.set(firstSeal, 'seal supports');
  if (firstPop >= 0) comments.set(firstPop, 'pops open when unlatched');
  if (firstStrut >= 0) comments.set(firstStrut, 'gas struts');
  const table = writeTable(['id1:', 'id2:'], records, { resetValues: { breakGroup: '', breakGroupType: 0, deformGroup: '', deformationTriggerRatio: '', deformLimitExpansion: '' }, comments });
  return closeTable(table, { beamType: '|NORMAL', beamPrecompression: 1, beamLongBound: 1, beamShortBound: 1, breakGroup: '', breakGroupType: 0, deformGroup: '', deformationTriggerRatio: '', deformLimitExpansion: '' });
}

function trianglesSection(tris: readonly StructTri[], group: string, preset: BeamPresetId, aero?: { lift: number; stall: number; drag: number; pos: (id: string) => [number, number, number] | undefined; downforce?: string }): WritableValue[] {
  const gm = GROUND_MODEL[BEAM_PRESET_VALUES[preset].nodeMaterial] ?? 'metal';
  const facesUp = (t: StructTri) => {
    const [a, b, c] = t.ids.map((id) => aero!.pos(id));
    if (!a || !b || !c) return false;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const len = Math.hypot(n[0]!, n[1]!, n[2]!);
    return len > 0 && n[2]! / len > 0.6;
  };
  const records: WritableRecord[] = tris.map((t) => {
    const lift = aero && facesUp(t) ? { liftCoef: scaled(aero.lift, aero.downforce), stallAngle: aero.stall } : undefined;
    const own = rowOptions(t.options, 'tri');
    const rowOnly = lift || own ? { ...lift, ...own } : undefined;
    return { values: { 'id1:': t.ids[0], 'id2:': t.ids[1], 'id3:': t.ids[2] }, options: { ...(aero ? { dragCoef: aero.drag } : {}), groundModel: gm, group, ...rowOnly }, ...(rowOnly ? { inlineOptions: rowOnly } : {}) };
  });
  const [head, ...rows] = writeTable(['id1:', 'id2:', 'id3:'], records, { resetValues: { group: '' }, inlineKeys: ['liftCoef', 'stallAngle'] });
  // The game carries the last values of one part's table on into the next one's: a fitted lip's lift isn't this panel's.
  return [head!, { liftCoef: '', stallAngle: '' }, ...rows, ...(aero ? [{ group: '', dragCoef: 100 }] : [{ group: '' }])];
}

function slotsFor(doc: Doc, children: readonly Part[], coreSlotType: string | null): WritableValue[] {
  const rows: WritableValue[] = [['name', 'allowTypes', 'denyTypes', 'default', 'description']];
  const seen = new Set<string>();
  for (const child of children) {
    const st = slotTypeOf(doc.parts, child);
    if (seen.has(st)) continue;
    seen.add(st);
    const base = child.variantOf ? doc.parts.find((p) => p.id === child.variantOf)! : child;
    const row: WritableValue[] = [st, [st], [], base.name, base.displayName];
    if (st === coreSlotType) row.push({ coreSlot: true });
    rows.push(row);
  }
  return rows;
}

/** The energy storages a set's engines and motors draw from, by name (the game's default is mainTank). */
export function fuelStoragesOf(parts: Readonly<Record<string, JbeamObject>>): string[] {
  const names = new Set<string>();
  for (const p of Object.values(parts))
    for (const section of Object.values(p)) {
      if (!isJbeamObject(section) || typeof section.requiredEnergyType !== 'string') continue;
      const named = typeof section.energyStorage === 'string' ? [section.energyStorage] : Array.isArray(section.energyStorage) ? section.energyStorage.filter((n): n is string => typeof n === 'string') : ['mainTank'];
      for (const n of named) names.add(n);
    }
  return [...names];
}

/** A hinged part and everything fitted to it (a door's glass and mirror, a spoiler on a boot lid): what moves with it. */
function ridingParts(doc: Pick<Doc, 'parts'>, partId: string): Set<string> {
  const on = new Set([partId]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const p of doc.parts) if (!on.has(p.id) && !p.variantOf && p.parentPartId && on.has(p.parentPartId)) grew = !!on.add(p.id);
  }
  return on;
}

/** The nodes of what moves with a hinged part: what its struts lift. */
function ridingNodes(doc: Pick<Doc, 'parts' | 'nodes'>, partId: string): StructNode[] {
  const on = ridingParts(doc, partId);
  return doc.nodes.filter((n) => on.has(n.partId));
}

/** Build every jbeam file of the mod. */
export function buildJbeamFiles(fullDoc: Doc, tax: TaxonomyLookup, opts: JbeamExportOptions): JbeamFile[] {
  const slug = fullDoc.meta.slug;
  const files: JbeamFile[] = [];
  // Fitted suspensions, engine and gearbox: their project parts are replaced by the game's own jbeam, brought over.
  const pt = fullDoc.powertrain;
  const fittedSources = allFitted(fullDoc).map((f) => f.sourceId);
  const fitted = new Set(fittedSources);
  const fromFitted = (k: string) => fitted.has(k.slice(0, k.indexOf(':')));
  const doc: Doc = { ...fullDoc, parts: fullDoc.parts.filter((p) => !SET_KINDS.has(p.taxonomyId) && !isEmptyPart(fullDoc, p)) };
  const setParts = new Set(fullDoc.parts.filter((p) => SET_KINDS.has(p.taxonomyId)).map((p) => p.id));
  // Nodes anything borrowed (a set, a plate, the hitch, the nitrous bottle) can bolt to: of parts in every
  // configuration (no variants), and of a part that comes in versions (a body in several kits) only the node
  // names every version has, so what is bolted on stays bolted whichever version a configuration picks (a kit
  // body's own nodes had the engine fall off the stock one).
  const safeIds = new Set(doc.parts.filter((p) => !p.variantOf).flatMap((p) => swapSafeParentNodes(fullDoc, p.id).map((n) => n.id)));
  const bodyNodes = fullDoc.nodes.filter((n) => !setParts.has(n.partId) && safeIds.has(n.id));
  // Where a borrowed suspension, engine or gearbox bolts on: the body shell (a truck's frame and cab). Not the
  // doors, hood, a cage a configuration can leave out, or an engine block of ours: a suspension tied to the
  // doors and the hood pulled the car apart as it settled.
  const mountNodes = (() => {
    const body = bodyPart(doc, tax);
    const structural = new Set(doc.parts.filter((p) => !p.variantOf && (p.id === body?.id || (SHELL_KINDS as readonly string[]).includes(p.taxonomyId))).map((p) => p.id));
    const nodes = bodyNodes.filter((n) => structural.has(n.partId));
    // A point its own car holds with next to nothing (the Bolide's ref1r, there to steer by: 3 MN/m in all) can't
    // carry a 6 MN/m bolt, let alone fifteen: it was flung off at spawn and took the fuel tanks with it.
    const spring = new Map<string, number>();
    for (const b of doc.beams) for (const id of [b.id1, b.id2]) spring.set(id, (spring.get(id) ?? 0) + (typeof b.options?.beamSpring === 'number' ? b.options.beamSpring : Infinity));
    return (nodes.length ? nodes : bodyNodes).map((n) => (n.asInGame && (spring.get(n.id) ?? 0) < MOUNT_HOLD ? { ...n, loose: true } : n));
  })();
  const extraSlots: WritableValue[] = [];
  // Parts not built from our structure (the game's sets, plates, the hitch): their beams load our nodes.
  // Each with the slot it fills: alternatives of one slot (the engines, an axle's suspensions) are never on the car together.
  const onGameCar = bodyNodes.some((n) => n.asInGame);
  const foreign: { slot: string; parts: JbeamObject[]; /** The set's parts by name, and the one that fills the slot. */ all?: Record<string, JbeamObject>; root?: string; /** Held just as on its own car: those nodes carried it there. */ asInGame?: boolean }[] = [];
  const bodyRails = (fullDoc.systems ?? []).flatMap((s) => (isJbeamObject(s.sections.rails) ? Object.keys(s.sections.rails) : []));
  const homeOf = (sourceId: string) => {
    const group = fittedGroups(fullDoc).find((g) => g.some((f) => f.sourceId === sourceId)) ?? [];
    const it = group.find((f) => f.sourceId === sourceId);
    if (it?.home) return { ...it.home, rails: bodyRails };
    // Another of its own car's, where the fitted one sits: its car holds the one as it holds the other. Bolted on
    // like a stranger, the 200BX's other engines and gearboxes put 98 kg on its body, whichever was in it.
    const place = (id: string) => JSON.stringify(fullDoc.sources?.find((s) => s.id === id)?.placement.position ?? [0, 0, 0]);
    const main = group.find((f) => f.home && carOf(f.setId) === carOf(it?.setId ?? '') && place(f.sourceId) === place(sourceId));
    if (!it || !main?.home) return undefined;
    const there = new Set([...fullDoc.nodes.map((n) => n.id), ...allFitted(fullDoc).flatMap((f) => (carOf(f.setId) === carOf(it.setId) ? nodesOf(f) : []))]);
    return { ...main.home, without: Object.keys(data(it.setId)?.anchors ?? {}).filter((id) => !there.has(id)), rails: bodyRails };
  };
  const carOf = (setId: string) => setId.split('/')[0];
  let foreignSlot = '';
  const data = (setId: string) => opts.suspensions?.[setId];
  // Meshes of a set bound to groups only the original car had ride on our body instead.
  const bodyGroup = (() => {
    const b = bodyPart(doc, tax);
    return b ? (flexGroupOf(doc, b) ?? undefined) : undefined;
  })();
  // Wheel and powertrain device names the axles before the one being brought already use (each is built once by the game).
  const usedNames = new Set<string>();
  // What of the systems went into a fitted set's own parts: not written again on the car.
  const usedBySets = new Set<string>();
  const bring = (setId: string, sourceId: string, tag: string, target: readonly { id: string; pos: [number, number, number]; loose?: boolean }[], tuning: Record<string, number>, slotRewrites?: Record<string, { slotType: string; part: string }>, edits?: PowertrainEdits, choices?: SetChoices, driveline?: PowertrainEdits, linkedNodes?: Record<string, string>, axle?: { steer?: number | undefined; used: ReadonlySet<string>; names: Set<string>; /** The axle's own tag: every suspension it can have names its nodes by it. */ tag: string }) => {
    const got = opts.suspensions?.[setId];
    if (!got) return null;
    // An axle beyond the first of its end carries its own copies of its wheels and tyres.
    const ownWheels = opts.wheelParts?.[sourceId];
    const own = got.raw ?? got.parts;
    const found = { ...got, parts: ownWheels ? { ...own, ...ownWheels } : own };
    // The game's other parts the user chose, then the engine and gearbox builders' changes, onto the game's parts before they're renamed.
    const picked = applyChoices(found, found.options, choices);
    // Parts the choices brought in may sit in slots with an offset too (already baked ones have none left).
    const chosen = { ...picked, parts: bakeSlotOffsets(picked.parts) };
    const edited = edits ? { ...chosen, parts: applyPowertrainEdits(chosen.parts, chosen.root, edits) } : chosen;
    const driven = driveline ? { ...edited, parts: applyDrivelineEdits(edited.parts, driveline) } : edited;
    let data = driven;
    if (axle) {
      const unique = renameClashingNames(scaleSteering(driven.parts, axle.steer ?? 1), axle.used, tag);
      for (const n of unique.names) axle.names.add(n);
      data = { ...driven, parts: unique.parts };
    }
    const meshNames: Record<string, string> = {};
    for (const [key, name] of opts.meshNames) if (key.startsWith(`${sourceId}:`) && !key.includes('/')) meshNames[key.slice(sourceId.length + 1)] = name;
    const offset = fullDoc.sources?.find((s) => s.id === sourceId)?.placement.position ?? [0, 0, 0];
    // The user's own moves of the set's meshes (with their track moves): the nodes follow them.
    const meshTransforms: Record<string, M> = {};
    for (const [key, m] of opts.meshTransforms ?? []) if (key.startsWith(`${sourceId}:`) && !key.includes('/')) meshTransforms[key.slice(sourceId.length + 1)] = m;
    // Every engine shares the e_ node names (only one is fitted at a time), so the gearbox fits whichever is chosen.
    const moved = transplantSuspension({ parts: data.parts, root: data.root, anchors: data.anchors, offset, allNodes: bodyNodes, partPrefix: `${slug}_${tag}_`, nodePrefix: `${tag.startsWith('E') ? 'e' : tag.startsWith('G') ? 'g' : (axle?.tag ?? tag).toLowerCase()}_`, target, meshNames, tuning, slotRewrites, linkedNodes, fallbackGroup: bodyGroup, held: found.held, ...(onGameCar ? { bolt: GAME_BOLT } : {}), home: homeOf(sourceId), track: trackChange(fullDoc, sourceId) ?? undefined, meshTransforms, ownWheels: !!ownWheels });
    const t = { ...moved, parts: overrideParts(moved.parts, fullDoc.systems ?? [], usedBySets) };
    for (const [name, content] of Object.entries(t.parts)) files.push({ file: `${fileNameOf(name)}.jbeam`, part: name, text: serializeJbeam({ [name]: content }), source: { id: sourceId, root: name === t.rootPart, ...(t.asInGame ? { asInGame: true as const } : {}) } });
    foreign.push({ slot: foreignSlot, parts: Object.values(t.parts), all: t.parts, root: t.rootPart, ...(t.asInGame ? { asInGame: true } : {}) });
    return t;
  };
  const axleSets: { index: number; t: ReturnType<typeof transplantSuspension> }[] = [];
  /** The other suspensions each axle offers. */
  const otherSets: typeof axleSets = [];
  // A drive shaft or differential that pushed against its own car's engine block (its torque
  // reaction nodes e3r, e4r, e2l) pushes against the block of the engine fitted here. Left to
  // stand-ins bolted to the body, one of them sat 146 mm out of place at rest.
  const blockOfEngine: Record<string, string> = {};
  const fittedEngine = pt?.engine ? opts.suspensions?.[pt.engine.setId] : undefined;
  if (fittedEngine) {
    // Only the points every engine that can be chosen has.
    const others = (pt?.alternates ?? []).map((a) => opts.suspensions?.[a.setId]).map((s) => (s ? blockNodes(s.parts) : new Map<string, unknown>()));
    for (const id of blockNodes(fittedEngine.parts).keys()) if (others.every((o) => o.has(id))) blockOfEngine[id] = `e_${id}`;
  }
  // Sets of one car know each other's nodes by name, and are joined where that car joins them (its
  // driveshaft runs from the gearbox to the rear differential, its engine sits on the front
  // subframe), not through stand-ins bolted to the body.

  // With the parts chosen for their slots: a transfer case has points the axles hang on as well.
  function nodesOf(f: { setId: string; choices?: SetChoices | undefined } | null | undefined): string[] {
    return Object.values(partsOf(f)).flatMap((p) => [...definedNodes(p).keys()]);
  }
  // With others to choose in its place, only the points every one of them has are always there; another car's go by the same names without being the same.
  const alwaysThere = (f: { setId: string; choices?: SetChoices | undefined }, others: readonly { setId: string; choices?: SetChoices | undefined }[] = [], /** Another car's gets stand-ins for them. */ stoodIn = false): string[] => {
    const strangers = others.some((o) => carOf(o.setId) !== carOf(f.setId));
    if (strangers && !stoodIn) return [];
    const theirs = others.filter((o) => carOf(o.setId) === carOf(f.setId)).map((o) => new Set(nodesOf(o)));
    return nodesOf(f).filter((id) => theirs.every((t) => t.has(id)));
  };
  const partsOf = (f: { setId: string; choices?: SetChoices | undefined } | null | undefined): Record<string, JbeamObject> => {
    const s = f ? opts.suspensions?.[f.setId] : undefined;
    return s ? applyChoices(s, s.options, f?.choices).parts : {};
  };
  // Axles still on the car they came with know each other's points too (the US semi's rear bogie is braced to the front springs).
  const ofOtherAxles = (i: number): Record<string, string> => {
    const mine = fullDoc.axles?.[i]?.fitted;
    const out: Record<string, string> = {};
    if (mine?.home)
      (fullDoc.axles ?? []).forEach((a, j) => {
        if (j === i || !a.fitted?.home || carOf(a.fitted.setId) !== carOf(mine.setId)) return;
        for (const id of alwaysThere(a.fitted, a.alternates, true)) if (!/^[fr]w\d/.test(id)) out[id] ??= `${axleTag(j).toLowerCase()}_${id}`;
      });
    return out;
  };
  const gearboxes = pt?.gearbox ? [pt.gearbox, ...(pt.gearboxes ?? [])].filter((g) => opts.suspensions?.[g.setId]) : [];
  // With other gearboxes to choose, only the points every one of them has are always there.
  const boxNodeNames: Record<string, string> = (() => {
    const [first, ...rest] = gearboxes.map((g) => new Set(Object.values(partsOf(g)).flatMap((p) => [...definedNodes(p).keys()])));
    return Object.fromEntries([...(first ?? [])].filter((id) => rest.every((r) => r.has(id))).map((id) => [id, `g_${id}`]));
  })();
  const ofBox = (setId: string) => (pt?.gearbox && carOf(pt.gearbox.setId) === carOf(setId) ? boxNodeNames : {});
  // Its engine's, too, whatever they're called (the bus's en1r).
  const engineNodeNames: Record<string, string> = fittedEngine && pt?.engine ? Object.fromEntries(alwaysThere(pt.engine, pt.alternates).map((id) => [id, `e_${id}`])) : {};
  const ofEngine = (setId: string) => (pt?.engine && carOf(pt.engine.setId) === carOf(setId) ? engineNodeNames : {});
  const ofAxles = (setId: string) => {
    const out: Record<string, string> = {};
    for (const { index, t } of axleSets) {
      const axle = fullDoc.axles![index]!;
      if (!axle.fitted || carOf(axle.fitted.setId) !== carOf(setId)) continue;
      const made = new Set(Object.values(t.parts).flatMap((p) => [...definedNodes(p).keys()]));
      const prefix = `${axleTag(index).toLowerCase()}_`;
      for (const id of alwaysThere(axle.fitted, axle.alternates, true)) if (made.has(`${prefix}${id}`)) out[id] ??= `${prefix}${id}`;
    }
    return out;
  };
  (fullDoc.axles ?? []).forEach((axle, i) => {
    if (!axle.fitted) return;
    foreignSlot = `axle:${i}`;
    // This axle's suspensions (one is installed at a time) share names freely; they avoid the earlier axles'.
    const names = new Set<string>();
    // They share node names as well, as the engines do: what is beamed to one is beamed to the other in its place.
    const unique = { steer: axle.steer, used: new Set(usedNames), names, tag: axleTag(i) };
    const t = bring(axle.fitted.setId, axle.fitted.sourceId, axleTag(i), mountNodes, axle.tuning, undefined, undefined, axle.fitted.choices, axle.edits, { ...ofOtherAxles(i), ...ofBox(axle.fitted.setId), ...ofEngine(axle.fitted.setId), ...blockOfEngine }, unique);
    if (!t) return;
    axleSets.push({ index: i, t });
    // The other suspensions for this axle fill the same slot: the player (or a configuration) picks one.
    const tags = axleTags(axle, i);
    const others = (axle.alternates ?? []).flatMap((alt) => {
      const a = bring(alt.setId, alt.sourceId, tags.get(alt.sourceId) ?? `${axleTag(i)}2`, mountNodes, axle.tuning, undefined, undefined, alt.choices, axle.edits, { ...ofOtherAxles(i), ...ofBox(alt.setId), ...ofEngine(alt.setId), ...blockOfEngine }, unique);
      if (a) otherSets.push({ index: i, t: a });
      return a ? [a.rootSlotType] : [];
    });
    for (const n of names) usedNames.add(n);
    extraSlots.push([t.rootSlotType, [t.rootSlotType, ...others], [], t.rootPart, `${axle.name} suspension`]);
    // The user's own meshes ride on the set's nodes (every node group the set's meshes used).
    const own = axle.ownMeshes.filter((k) => opts.meshNames.has(k) && !fullDoc.ignoredMeshes.includes(k)).map((k) => opts.meshNames.get(k)!);
    if (own.length) {
      const groups = new Set<string>();
      const setParts = data(axle.fitted.setId)?.parts ?? {};
      const made = setGroups(setParts);
      for (const p of Object.values(setParts)) {
        if (!Array.isArray(p.flexbodies)) continue;
        for (const row of p.flexbodies.slice(1)) if (Array.isArray(row) && Array.isArray(row[1])) for (const g of row[1]) if (typeof g === 'string') groups.add(made.has(g) || !bodyGroup ? g : bodyGroup);
      }
      const root = t.parts[t.rootPart]!;
      const rows = Array.isArray(root.flexbodies) ? root.flexbodies : [['mesh', '[group]:', 'nonFlexMaterials']];
      root.flexbodies = [...rows, ...own.map((m) => [m, [...groups]])];
      const file = files.find((f) => f.part === t.rootPart);
      if (file) file.text = serializeJbeam({ [t.rootPart]: root });
    }
  });
  // The gearbox plugs into the engine's transmission slot (renamed ahead so the engine can point at it).
  const box = pt?.gearbox ? opts.suspensions?.[pt.gearbox.setId] : undefined;
  const boxSlot = box ? firstSlotType(box.parts[box.root]) || box.root : null;
  const boxTags = gearboxTags(pt);
  const boxTag = (pt?.gearbox && boxTags.get(pt.gearbox.sourceId)) ?? 'G';
  const boxSlotType = gearboxes.length > 1 ? gearboxSlotType(slug) : `${slug}_${boxTag}_${boxSlot}`;
  // Each engine's transmission slot is pointed at our gearbox.
  const rewritesFor = (setId: string) => {
    const engineData = opts.suspensions?.[setId];
    const slots = engineData && boxSlot ? Object.values(engineData.parts).flatMap((p) => slotDefaultsOf(p).filter((r) => /transmission|transaxle|gearbox/i.test(r.type)).map((r) => r.type)) : [];
    return { slots, rewrites: Object.fromEntries(slots.map((st) => [st, { slotType: boxSlotType, part: `${slug}_${boxTag}_${box!.root}` }])) };
  };
  const engineTransmissionSlots = pt?.engine ? rewritesFor(pt.engine.setId).slots : [];
  // An engine's mounts often sit on the gearbox's nodes: point them at the gearbox's renamed ones (its prefix is g_).
  const gearboxNodes: Record<string, string> = engineTransmissionSlots.length && box ? boxNodeNames : {};
  let engineNodes: { id: string; pos: [number, number, number]; weight?: number; structural?: boolean }[] = [];
  let engineParts: Record<string, JbeamObject> | null = null;
  let gearboxParts: Record<string, JbeamObject> | null = null;
  let otherBoxes: ReturnType<typeof transplantSuspension>[] = [];
  // Every engine that can sit in front of the gearbox (the default and the alternates).
  const engineRevs: RevRange[] = [];
  // The mod's own engine sounds: their sampleName marks become the blends' names in the mod.
  const withBlends = (edits: PowertrainEdits | undefined) => (edits?.texts ? { ...edits, texts: resolveBlendTexts(edits.texts, slug, fullDoc.features?.sound?.blends ?? []) } : edits);
  if (pt?.engine) {
    const tags = engineTags(pt);
    foreignSlot = 'engine';
    const t = bring(pt.engine.setId, pt.engine.sourceId, tags.get(pt.engine.sourceId) ?? 'E', mountNodes, pt.engine.tuning, rewritesFor(pt.engine.setId).rewrites, withBlends(pt.engine.edits), pt.engine.choices, undefined, { ...ofAxles(pt.engine.setId), ...gearboxNodes });
    if (t) {
      // One engine slot name whichever engine is the default (engines from different cars name theirs differently), so configurations keep working.
      const engineSlot = engineSlotType(slug);
      const setSlot = (part: string, content: JbeamObject | undefined) => {
        if (!content) return;
        content.slotType = engineSlot;
        const file = files.find((f) => f.part === part);
        if (file) file.text = serializeJbeam({ [part]: content });
      };
      if (engineSlot !== t.rootSlotType) setSlot(t.rootPart, t.parts[t.rootPart]);
      extraSlots.push([engineSlot, [engineSlot], [], t.rootPart, 'Engine']);
      engineNodes = Object.values(t.parts).flatMap((p) => {
        const weights = definedWeights(p);
        return [...definedNodes(p)].map(([id, pos]) => ({ id, pos, weight: weights.get(id), structural: false }));
      });
      engineParts = t.parts;
      const range = engineRevRange(Object.values(t.parts));
      if (range) engineRevs.push(range);
      // The engine designer's own model rides on the engine's nodes, on the groups the game engine's meshes used.
      const own = (pt.engine.ownMeshes ?? []).filter((k) => opts.meshNames.has(k) && !fullDoc.ignoredMeshes.includes(k)).map((k) => opts.meshNames.get(k)!);
      if (own.length) {
        const setParts = data(pt.engine.setId)?.parts ?? {};
        const made = setGroups(setParts);
        const used = new Set<string>();
        for (const p of Object.values(setParts)) {
          if (!Array.isArray(p.flexbodies)) continue;
          for (const row of p.flexbodies.slice(1)) if (Array.isArray(row) && Array.isArray(row[1])) for (const g of row[1]) if (typeof g === 'string' && made.has(g)) used.add(g);
        }
        const groups = used.size ? [...used] : [...made];
        const root = t.parts[t.rootPart]!;
        const rows = Array.isArray(root.flexbodies) ? root.flexbodies : [['mesh', '[group]:', 'nonFlexMaterials']];
        root.flexbodies = [...rows, ...own.map((m) => [m, groups])];
        const file = files.find((f) => f.part === t.rootPart);
        if (file) file.text = serializeJbeam({ [t.rootPart]: root });
      }
      // The other engines fill the same slot: the player (or a configuration) picks one.
      for (const alt of pt.alternates ?? []) {
        const a = bring(alt.setId, alt.sourceId, tags.get(alt.sourceId) ?? 'E2', mountNodes, alt.tuning, rewritesFor(alt.setId).rewrites, withBlends(alt.edits), alt.choices, undefined, { ...ofAxles(alt.setId), ...(rewritesFor(alt.setId).slots.length ? gearboxNodes : {}) });
        if (a) setSlot(a.rootPart, a.parts[a.rootPart]);
        const altRange = a ? engineRevRange(Object.values(a.parts)) : null;
        if (altRange) engineRevs.push(altRange);
      }
    }
  }
  if (pt?.gearbox) {
    // Its beams to its own car's engine block go to the same points of the engine fitted here, by name
    // (by place, a block of another size left them on stand-ins bolted to the body).
    foreignSlot = 'gearbox';
    const bringBox = (g: NonNullable<typeof pt.gearbox>) => bring(g.setId, g.sourceId, boxTags.get(g.sourceId) ?? 'G', [...engineNodes, ...mountNodes], g.tuning, undefined, g.edits, g.choices, undefined, { ...ofAxles(g.setId), ...ofEngine(g.setId), ...blockOfEngine });
    const putBack = (parts: Record<string, JbeamObject>, name: string) => {
      const file = files.find((f) => f.part === name);
      if (file) file.text = serializeJbeam({ [name]: parts[name]! });
    };
    const t = bringBox(pt.gearbox);
    // The other gearboxes fill the same slot: the player (or a configuration) picks one.
    const all = [...(t ? [{ g: pt.gearbox, t }] : []), ...gearboxes.slice(1).flatMap((g) => {
      const other = bringBox(g);
      return other ? [{ g, t: other }] : [];
    })];
    if (all.length > 1)
      for (const b of all) {
        b.t.parts[b.t.rootPart]!.slotType = boxSlotType;
        putBack(b.t.parts, b.t.rootPart);
      }
    // Without an engine of ours to plug into, the gearbox hangs off the body.
    if (t && !engineTransmissionSlots.length) extraSlots.push([all.length > 1 ? boxSlotType : t.rootSlotType, [all.length > 1 ? boxSlotType : t.rootSlotType], [], t.rootPart, 'Transmission']);
    // Its launch and shift revs were written for its own car's engine: brought into ours' range
    // (a race transaxle behind a bus diesel never let the clutch in). What the modder set stays.
    const revs = engineRevs.length ? { idle: Math.max(...engineRevs.map((r) => r.idle)), limit: Math.min(...engineRevs.map((r) => r.limit)) } : null;
    for (const { g, t } of revs ? all : []) {
      const keep = new Set(Object.keys(g.edits?.fields ?? {}).map((k) => `${slug}_${boxTags.get(g.sourceId) ?? 'G'}_${k}`));
      const fitted = fitShiftingToEngine(t.parts, t.rootPart, revs!, keep);
      for (const name of fitted.changed) {
        // Changed in place: the drive shafts below and the car's load sums hold on to these parts.
        Object.assign(t.parts[name]!, fitted.parts[name]);
        const file = files.find((f) => f.part === name);
        if (file) file.text = serializeJbeam({ [name]: t.parts[name]! });
      }
    }
    if (t) gearboxParts = t.parts;
    otherBoxes = all.slice(1).map((b) => b.t);
  }
  // Drive shafts: join the gearbox to the driven axles' differentials (and drop the rest's rows).
  if (axleSets.length && (engineParts || gearboxParts)) {
    const axles = fullDoc.axles ?? [];
    const plan = planDrivetrain({ engine: engineParts, gearbox: gearboxParts, axles: axleSets.map(({ index, t }) => ({ index, name: axles[index]!.name, y: axles[index]!.y, parts: t.parts })), body: systemDevices(fullDoc.systems) }, pt?.drivetrain ?? DEFAULT_DRIVETRAIN);
    // First the other suspensions each axle offers (they read the fitted one's as it came).
    for (const { index, t } of otherSets)
      for (const part of applyAlternate(t.parts, t.rootPart, planAlternate(plan, index, axleSets.find((a) => a.index === index)!.t.parts, t.parts))) {
        const file = files.find((f) => f.part === part);
        if (file) file.text = serializeJbeam({ [part]: t.parts[part]! });
      }
    for (const { index, t } of axleSets) {
      for (const part of applyDrivetrainToAxle(t.parts, plan, index)) {
        const file = files.find((f) => f.part === part);
        if (file) file.text = serializeJbeam({ [part]: t.parts[part]! });
      }
    }
    if (gearboxParts)
      for (const part of applyDrivetrainToGearbox(gearboxParts, plan)) {
        const file = files.find((f) => f.part === part);
        if (file) file.text = serializeJbeam({ [part]: gearboxParts[part]! });
      }
    // Whichever gearbox is in turns the same shafts and differentials.
    for (const other of gearboxParts ? otherBoxes : [])
      for (const part of joinOtherGearbox(gearboxParts!, other.parts, other.rootPart)) {
        const file = files.find((f) => f.part === part);
        if (file) file.text = serializeJbeam({ [part]: other.parts[part]! });
      }
    if (plan.rows) {
      const name = `${slug}_drivetrain`;
      files.push({ file: `${name}.jbeam`, part: name, text: serializeJbeam({ [name]: { information: { authors: opts.author || 'JBeam Forge', name: 'Drive shafts' }, slotType: name, powertrain: plan.rows as WritableValue[] } }) });
      extraSlots.push([name, [name], [], name, 'Drive shafts', { coreSlot: true }]);
    }
  }
  const body = bodyPart(doc, tax);
  const byId = new Map(doc.parts.map((p) => [p.id, p]));
  // Children hang on the parent's *slot*: every variant of the parent declares the same child slots.
  const childrenOf = (p: Part) => {
    const slot = slotTypeOf(doc.parts, p);
    return doc.parts.filter((c) => {
      const parent = c.parentPartId ? byId.get(c.parentPartId) : undefined;
      return !!parent && c.id !== p.id && slotTypeOf(doc.parts, parent) === slot;
    });
  };
  const roots = doc.parts.filter((p) => !p.parentPartId || !byId.has(p.parentPartId));
  const bodySlot = body ? slotTypeOf(doc.parts, body) : null;
  // The car's own engine model with one of the game's engines fitted: the game's engine is the
  // real one now, in the same place. The model stays as a light shell that collides with nothing,
  // or two engine blocks would fight for the bay and push the bonnet off. (Lightened here, so the
  // easing of its beams goes by the weight it will have.)
  // Parts taken from a running car are never that: its engine came as the fitted one (the city bus's engine door isn't).
  const isShell = (part: Part) => part.taxonomyId === 'engine' && !!engineParts && !doc.nodes.some((n) => n.partId === part.id && n.asInGame);
  const ownNodes = (part: Part) => {
    const entry = tax.entry(part.taxonomyId);
    const nodes = entry && partRole(entry, partSettings(doc, part, entry)) === 'own' ? doc.nodes.filter((n) => n.partId === part.id) : [];
    return isShell(part) ? nodes.map((n) => ({ ...n, weight: Math.max(0.5, Math.round(n.weight * SHELL_WEIGHT * 1000) / 1000), options: { ...n.options, collision: false, selfCollision: false } })) : nodes;
  };
  // The game's physical occupants (0.40): every seat with structure seats one; the driver's is the
  // front seat on the driver camera's side.
  const isSeat = (p: Part) => ['seat', 'rear_seat'].includes(tax.entry(p.taxonomyId)?.id ?? '') && ownNodes(p).length >= 4;
  // A car of the game's says who sits where: a seat of its own it leaves empty stays empty.
  const theirs = doc.parts.flatMap((p) => p.occupants ?? []);
  const seatIdOf = seatIds(doc.parts.filter((p) => !p.variantOf && !p.occupants?.length && isSeat(p) && !(theirs.length && ownNodes(p).every((n) => n.asInGame))).map((p) => ({ id: p.id, nodes: ownNodes(p) })), theirs.map((o) => o.id));
  const driverCam = fullDoc.cameras?.find((c) => c.type === 'driver');
  const hand: Hand = driverCam && driverCam.pos[0] < 0 ? 'RHD' : 'LHD';
  const driverSeat = theirs.some((o) => o.vars.$isDriver) ? null : [...seatIdOf].find(([, id]) => id === (hand === 'RHD' ? 'FR' : 'FL'))?.[0] ?? null;
  // With a game suspension on an axle, that axle's own wheels, tyres and brakes ride on the game's wheel:
  // the rim and disc spin with its hub, the tyre with its tyre, the caliper steers with the knuckle.
  const wheelGroups = new Map<string, string[]>();
  (fullDoc.axles ?? []).forEach((axle, i) => {
    const set = axle.fitted ? opts.suspensions?.[axle.fitted.setId] : undefined;
    if (!set || i > 1) return;
    for (const w of setWheels(set.parts)) {
      const corner = `${i === 0 ? 'F' : 'R'}${w.side}`;
      for (const p of doc.parts.filter((x) => x.position === corner)) {
        const g = p.taxonomyId === 'tire' ? w.tireGroup : p.taxonomyId === 'brake_caliper' ? w.armGroup : ['wheel', 'brake_disc', 'brake_drum', 'hub'].includes(p.taxonomyId) ? w.hubGroup : undefined;
        if (g) wheelGroups.set(p.id, [g]);
      }
    }
  });
  const groupOf = (part: Part) => (ownNodes(part).length ? slotTypeOf(doc.parts, part) : flexGroupOf(doc, part));

  // Plates, tow hitch, nitrous, paint designs, and the game's global slots.
  const fx = buildFeatureParts(fullDoc.features ?? { plates: { front: null, rear: null }, hitch: null, nitrous: null, skins: [] }, {
    slug,
    author: opts.author,
    groupOf: (id) => {
      const p = byId.get(id);
      return p ? groupOf(p) : null;
    },
    nodes: bodyNodes.map((n) => ({ id: n.id, pos: n.pos, partId: n.partId })),
    hasPart: (id) => !!byId.get(id) && !!tax.entry(byId.get(id)!.taxonomyId),
    bodyPartId: body?.id ?? null,
    hasHorn: (fullDoc.systems ?? []).some((s) => !s.off && Array.isArray(s.sections.soundscape) && s.sections.soundscape.some((r) => Array.isArray(r) && r[0] === 'horn')),
    hasEngine: !!pt?.engine && !!opts.suspensions?.[pt.engine.setId],
    fuelStorages: [...new Set([...ownStorages(fullDoc.systems ?? []).values()].flat().concat([pt?.engine, ...(pt?.alternates ?? [])].flatMap((e) => (e ? fuelStoragesOf(opts.suspensions?.[e.setId]?.parts ?? {}) : []))))],
  });
  for (const [name, content] of Object.entries(fx.parts)) files.push({ file: `${name}.jbeam`, part: name, text: serializeJbeam({ [name]: content }) });
  foreign.push({ slot: 'features', parts: Object.values(fx.parts) as JbeamObject[] });

  const main: WritableObject = {
    [slug]: {
      information: { authors: opts.author || 'JBeam Forge', name: doc.meta.name },
      slotType: 'main',
      ...(opts.glowMap && Object.keys(opts.glowMap).length ? { glowMap: opts.glowMap as unknown as WritableValue } : {}),
      slots2: [...slotsFor(doc, roots, bodySlot), ...fx.mainSlots],
    },
  };
  files.push({ file: `${slug}.jbeam`, part: slug, text: serializeJbeam(main) });

  // Animated meshes move as props, not flexbodies (those that can't be hung stay flexbodies).
  const propFrames = exportableProps(fullDoc, bodyPart(doc, tax)?.id, nodesExported(doc, tax));
  const propKeys = new Set(propFrames.keys());
  // Nodes the game's borrowed sets bring: a system may sit on those as well as on the car's own.
  // Another car's suspension to choose: what the engine, the gearbox or another axle hangs on there it brings along.
  const rewrite = (all: Record<string, JbeamObject>, name: string) => {
    const file = files.find((f) => f.part === name);
    if (file) file.text = serializeJbeam({ [name]: all[name]! });
  };
  const tanks = ownStorages(fullDoc.systems ?? []);
  if (tanks.size) for (const f of foreign) for (const [name, part] of Object.entries(f.all ?? {})) if (drawFrom(part, tanks)) rewrite(f.all!, name);
  for (const { index, t } of otherSets) {
    const main = axleSets.find((a) => a.index === index)?.t;
    if (!main) continue;
    const slot = `axle:${index}`;
    const outside = foreign.filter((f) => f.slot !== slot).flatMap((f) => f.parts);
    const said = JSON.stringify([outside, fullDoc.systems ?? []]);
    const has = new Set(Object.values(t.parts).flatMap((p) => [...definedNodes(p).keys()]));
    const prefix = `${axleTag(index).toLowerCase()}_`;
    const wanted = new Map(Object.values(main.parts).flatMap((p) => [...definedNodes(p)]).filter(([id]) => id.startsWith(prefix) && !has.has(id) && (said.includes(`"${id}"`) || said.includes(`"${id.slice(prefix.length)}"`))));
    if (!wanted.size) continue;
    const pull = new Map<string, number>();
    for (const b of outside.flatMap(foreignBeams)) for (const id of [b.id1, b.id2]) if (wanted.has(id)) pull.set(id, (pull.get(id) ?? 0) + b.spring);
    standIns(t.parts[t.rootPart]!, [...wanted].map(([id, pos]) => ({ id, pos, spring: pull.get(id) ?? 0 })), mountNodes, onGameCar ? GAME_BOLT : undefined);
    rewrite(t.parts, t.rootPart);
  }
  const gameNodes = new Set(foreign.flatMap((f) => f.parts.flatMap((p) => (Array.isArray(p.nodes) ? p.nodes.slice(1) : []).flatMap((r) => (Array.isArray(r) && typeof r[0] === 'string' ? [r[0]] : [])))));
  // The systems as they go in: on nodes that are there, with the mod's names for the meshes they move.
  const ownNodeIds = new Set(doc.nodes.map((n) => n.id));
  const keyInModel = new Map(Object.keys(doc.assignments).filter((k) => !fromFitted(k) && opts.meshNames.has(k) && !doc.ignoredMeshes.includes(k)).map((k) => [nameInModel(k), k]));
  const inMod = new Set(opts.meshNames.values());
  // A part of the body that hangs on its car's own axles, engine or gearbox (the Van's drive shaft turns
  // between the rear axle and the gearbox) finds those points by the names they have here. Only those of
  // the car most of the sets are from: another car's ax3r is somewhere else.
  const fittedSets = [...(fullDoc.axles ?? []).map((a) => a.fitted?.setId), pt?.engine?.setId, pt?.gearbox?.setId].filter((x): x is string => !!x);
  const cars = new Map<string, number>();
  for (const s of fittedSets) cars.set(carOf(s)!, (cars.get(carOf(s)!) ?? 0) + 1);
  const home = [...cars].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  const ofGear: Record<string, string> = { ...ofBox(home), ...ofEngine(home), ...blockOfEngine, ...ofAxles(home) };
  const gearNode = (id: string) => (ownNodeIds.has(id) || gameNodes.has(id) ? id : (ofGear[id] ?? id));
  const { first, systems } = basesFirst((fullDoc.systems ?? [])
    .filter((s) => !s.off)
    .map((s) => ({ ...s, sections: presentSections(renameInSections(withoutUsed(s.sections, usedBySets), gearNode), (id) => ownNodeIds.has(id) || gameNodes.has(id) || WHEEL_NODE.test(id)) })));
  if (Object.keys(first).length) {
    Object.assign(main[slug] as WritableObject, first);
    files.find((f) => f.part === slug)!.text = serializeJbeam(main);
  }
  for (const s of systems) for (const mesh of movedMeshes(s.sections.props)) if (keyInModel.has(mesh)) propKeys.add(keyInModel.get(mesh)!);
  const meshInMod = (mesh: string) => (keyInModel.has(mesh) ? opts.meshNames.get(keyInModel.get(mesh)!) : inMod.has(mesh) ? mesh : undefined);
  const gameOwn = new Set(doc.nodes.filter((n) => n.asInGame).map((n) => n.id));
  const saidOf = new Map(Object.entries(fullDoc.meshOptions ?? {}).flatMap(([k, o]) => (opts.meshNames.has(k) ? [[opts.meshNames.get(k)!, o] as const] : [])));
  const meshesOf = (partId: string) =>
    Object.keys(doc.assignments)
      .filter((k) => doc.assignments[k] === partId && !doc.ignoredMeshes.includes(k) && opts.meshNames.has(k) && !fromFitted(k) && !propKeys.has(k))
      .map((k) => opts.meshNames.get(k)!)
      .sort();

  const reinforce: [(typeof foreign)[number], StructNode[], Softening][] = [];
  const softening = softenForGame(doc, tax, ownNodes, foreign, fullDoc.hydros ?? [], fullDoc.variables ?? []);
  // With others to choose in a slot, each says for itself what the body has to weigh under it, so the car as it was
  // weighs what it did: it names the body's points again, which the game takes as the last word on them.
  const shellPart = bodyPart(doc, tax);
  const choosable = new Set(foreign.map((f) => f.slot).filter((s, i, all) => s !== 'features' && all.indexOf(s) !== i));
  const bringers = foreign.filter((f) => !f.asInGame && f.all && f.root && choosable.has(f.slot));
  if (shellPart && bringers.length && !doc.parts.some((p) => p.variantOf === shellPart.id) && !(fullDoc.variables ?? []).some((v) => v.partId === shellPart.id && v.setting === 'mass')) {
    const shellNodes = ownNodes(shellPart).filter((n) => n.asInGame);
    const alone = shellNodes.length ? softenForGame(doc, tax, ownNodes, foreign.filter((f) => !bringers.includes(f)), fullDoc.hydros ?? [], fullDoc.variables ?? []) : null;
    if (alone) {
      for (const f of bringers) {
        const withIt = softenForGame(doc, tax, ownNodes, foreign.filter((x) => x === f || !bringers.includes(x) || x.slot !== f.slot), fullDoc.hydros ?? [], fullDoc.variables ?? []);
        const pulled = new Set(f.parts.flatMap(foreignBeams).flatMap((b) => [b.id1, b.id2]));
        const heavier = shellNodes.filter((n) => pulled.has(n.id) && (withIt.weights.get(n.id) ?? n.weight) > (alone.weights.get(n.id) ?? n.weight));
        if (heavier.length) reinforce.push([f, heavier, withIt]);
      }
      for (const n of shellNodes) {
        const w = alone.weights.get(n.id);
        if (w === undefined) softening.weights.delete(n.id);
        else softening.weights.set(n.id, w);
      }
    }
  }
  const nodePos = new Map<string, [number, number, number]>();
  for (const n of doc.nodes) if (!nodePos.has(n.id)) nodePos.set(n.id, n.pos);
  opts.onStability?.({ softened: softening.softened, addedKg: softening.addedKg, heavier: softening.weights.size });
  // A part and its variants are never fitted together: they count as one part here.
  const baseOf = new Map(doc.parts.map((p) => [p.id, p.variantOf ?? p.id]));
  const touchingParts = nodesTouchingOtherParts(
    doc.nodes.map((n) => ({ id: n.id, pos: n.pos, partId: baseOf.get(n.partId) ?? n.partId })),
    doc.tris.map((t) => ({ ids: t.ids, partId: baseOf.get(t.partId) ?? t.partId })),
    undefined,
    // Doors, the bonnet and the boot lid too. They were left to collide where they shut against the
    // body, but their latch, hinges and seal supports are what hold them, and the contact shoved
    // them out of shape the moment the car spawned (a bonnet's corners 23 mm, a boot lid 26 mm, measured
    // in the game): their edges looked torn and the doors stood ajar.
  );
  // Nodes beside a fitted suspension's wheels too. On a suspension softer or lower than the body
  // was drawn for, the tyre rides tucked up into the arch, and arch nodes that collided with it
  // were pushed out of shape and held the wheel back.
  const touching = new Set(touchingParts);
  // And what stands in the way of a door, bonnet or lid on its way open.
  const blocking = (hinges: readonly Hinge[]) =>
    nodesBlockingHinges(
      doc.nodes.map((n) => ({ id: n.id, pos: n.pos, partId: n.partId })),
      doc.tris.map((t) => ({ ids: t.ids, partId: t.partId })),
      hinges.map((h) => ({ axis: h.axis, openAngle: h.openAngle, direction: h.direction, moving: ridingParts(doc, h.partId) })),
    );
  // Side doors swing about an upright line; they alone are slammed hard enough to hook trim beside them.
  const upright = (h: Hinge) => Math.abs(h.axis[1][2] - h.axis[0][2]) > 0.7 * Math.hypot(...h.axis[1].map((x, i) => x - h.axis[0][i]!));
  const doorsWay = blocking(doc.hinges.filter(upright));
  const bodyId = bodyPart(doc, tax)?.id;
  const structure = new Set(doc.parts.filter((p) => (SHELL_KINDS as readonly string[]).includes(p.taxonomyId) || p.id === bodyId || p.variantOf === bodyId).map((p) => p.id));
  for (const h of doc.hinges) for (const id of ridingParts(doc, h.partId)) structure.add(id);
  for (const list of [doorsWay, blocking(doc.hinges.filter((h) => !upright(h))), restOfTrim(doc.nodes, doorsWay, structure)]) for (const id of list) touching.add(id);
  for (const axle of fullDoc.axles ?? []) {
    const parts = axle.fitted ? opts.suspensions?.[axle.fitted.setId]?.parts : undefined;
    if (!axle.fitted || !parts) continue;
    const offset = fullDoc.sources?.find((s) => s.id === axle.fitted!.sourceId)?.placement.position ?? [0, 0, 0];
    for (const wheel of setWheels(parts, offset))
      for (const n of bodyNodes) {
        const v = [n.pos[0] - wheel.centre[0], n.pos[1] - wheel.centre[1], n.pos[2] - wheel.centre[2]];
        const along = v[0]! * wheel.axis[0] + v[1]! * wheel.axis[1] + v[2]! * wheel.axis[2];
        // Where only the hub face is known the tyre is outboard of it.
        if (wheel.exact ? Math.abs(along) > WHEEL_ZONE_SIDE : along < -0.1 || along > 2 * WHEEL_ZONE_SIDE) continue;
        if (Math.sqrt(Math.max(0, v[0]! ** 2 + v[1]! ** 2 + v[2]! ** 2 - along ** 2)) <= WHEEL_ZONE_RADIUS) touching.add(n.id);
      }
  }

  for (const part of doc.parts) {
    const entry = tax.entry(part.taxonomyId);
    if (!entry) continue;
    const settings = partSettings(doc, part, entry);
    const preset = materialDefaults(entry, part.constructionMaterial).beamPreset;
    const own = partRole(entry, settings) === 'own';
    const shell = isShell(part);
    // A hinged part's hinge and latch nodes sit on top of nodes of its skin (and the latch's other
    // half belongs with the body): out of the group its meshes are hung on, or the game builds a
    // mesh's frame on two nodes no distance apart and the skin there tears into spikes. Nor do they
    // collide: they are points of a mechanism, not surface, and one a few centimetres under the
    // part's own skin was pushed away by it.
    // A car opened from the game hinges on its door's real corners: those stay as the game had them.
    const helpers = doc.hinges.some((h) => h.partId === part.id && !h.latchNodes) ? hingeIds(doc, part.id) : null;
    const helperIds = new Set(helpers ? [...helpers.hinge, helpers.latchPart, helpers.latchBody].filter((x): x is string => !!x) : []);
    const nodes = (own ? ownNodes(part) : []).map((n) => (helperIds.has(n.id) ? { ...n, options: { ...n.options, group: '', collision: false, selfCollision: false } } : n));
    const beams = own ? doc.beams.filter((b) => b.partId === part.id) : [];
    const tris = own && !shell ? doc.tris.filter((t) => t.partId === part.id) : [];
    const slotType = slotTypeOf(doc.parts, part);
    const group = nodes.length ? slotType : flexGroupOf(doc, part);
    const groups = !nodes.length ? wheelGroups.get(part.id) : undefined;
    const meshes = meshesOf(part.id);
    const seatId = nodes.length >= 4 ? seatIdOf.get(part.variantOf ?? part.id) : undefined;
    const own1 = (part.occupants ?? []).map((o) => ownOccupantSlot(o, part.displayName, nodes, (id) => ownNodeIds.has(id), meshInMod));
    // A seat of the game's that has lost a node they hang from seats one, by its shape.
    const shapeId = seatId ?? (own1.length && own1.every((o) => !o) && nodes.length >= 4 ? part.occupants![0]!.id : undefined);
    const isDriver = part.occupants?.[0]?.vars.$isDriver;
    const occupants = own1.some((o) => o)
      ? own1.flatMap((o) => (o ? [o] : []))
      : shapeId
        ? [seatOccupantSlot(shapeId, part.displayName, nodes, { driver: isDriver === 'RHD' || isDriver === 'LHD' ? isDriver : (part.variantOf ?? part.id) === driverSeat ? hand : null, mesh: meshes[0] })]
        : [];

    const content: Record<string, WritableValue> = {
      information: { authors: opts.author || 'JBeam Forge', name: part.displayName, value: partPrice(part, entry) },
      slotType,
    };
    const kids = childrenOf(part);
    if (kids.length) content.slots2 = slotsFor(doc, kids, null);
    // The body carries the fitted suspensions' slots.
    // Plates and the hitch hang on the mount's slot, so every variant of it carries them.
    const featureSlots = doc.parts.filter((p) => slotTypeOf(doc.parts, p) === slotType).flatMap((p) => fx.partSlots.get(p.id) ?? []);
    // Every version of the body shell (a kit body is a variant of it) carries what the car hangs on it: the
    // suspensions' and engine's slots, the features, the reference nodes and cameras; a kit body without them
    // spawned as a shell on the ground with no wheels.
    const bodyShell = !!body && (part.id === body.id || part.variantOf === body.id);
    const moreSlots = [...(bodyShell ? extraSlots : []), ...featureSlots, ...occupants];
    if (moreSlots.length) content.slots2 = [...((content.slots2 as WritableValue[] | undefined) ?? [['name', 'allowTypes', 'denyTypes', 'default', 'description']]), ...moreSlots];
    if (bodyShell) Object.assign(content, fx.bodySections);
    if (bodyShell && doc.proxy.dragScale !== undefined && doc.proxy.dragScale !== 1) content.scaledragCoef = num(doc.proxy.dragScale);
    if (bodyShell && doc.proxy.refNodes) {
      // The reference nodes were placed on the stock shell: a version without those node names places its own.
      const ids = new Set(nodes.map((n) => n.id));
      const { ref, back, left, up, leftCorner, rightCorner } = doc.proxy.refNodes;
      // Another part's point will do too: the 200BX's corners are its radiator support's, its up its hatch floor's.
      const elsewhere = new Set(doc.nodes.filter((n) => n.partId !== body.id && n.partId !== part.id).map((n) => n.id));
      const kept = [ref, back, left, up, leftCorner, rightCorner].every((id) => ids.has(id) || elsewhere.has(id)) ? doc.proxy.refNodes : null;
      const placed = kept && refLean(kept, doc.nodes) <= 5 ? null : placeRefNodes(nodes);
      // Placed again as well when they lean: projects from before they were picked by straightness.
      const r = kept && (!placed || refLean(placed, nodes) >= refLean(kept, doc.nodes)) ? kept : (placed ?? doc.proxy.refNodes);
      content.refNodes = [['ref:', 'back:', 'left:', 'up:', 'leftCorner:', 'rightCorner:'], [r.ref, r.back, r.left, r.up, r.leftCorner, r.rightCorner]];
      content.cameraExternal = cameraFor(nodes);
      // A seat's occupant brings the driver's and passengers' views: the stock cars leave those cameras out.
      const cams = (fullDoc.cameras ?? []).filter((c) => !(c.type === 'driver' && driverSeat) && !(c.type === 'passenger' && seatIdOf.size > (driverSeat ? 1 : 0)));
      const internal = cams.length ? camerasInternalSection(cams, nodes) : null;
      if (internal) content.camerasInternal = internal;
    }
    const glass = entry.beamPreset === 'glass_brittle' && nodes.length > 0;
    if (meshes.length && (groups ?? group)) {
      const bind = groups ?? flexGroupsOf(doc, part, group!);
      const rows: WritableValue[] = [['mesh', '[group]:', 'nonFlexMaterials']];
      for (const m of meshes) {
        const said = saidOf.get(m);
        const mat = glass && !said ? opts.meshMaterials?.get(m)?.[0] : undefined;
        if (mat && (!opts.glassMaterials || opts.glassMaterials.has(mat))) rows.push({ deformGroup: glassBreakGroup(part), deformMaterialBase: mat, deformMaterialDamaged: damagedMaterialName(mat) });
        rows.push(said ? [m, bind, [], said] : [m, bind]);
      }
      if (glass && rows.length > meshes.length + 1) rows.push({ deformGroup: '' });
      content.flexbodies = rows;
    }
    const props = [...propFrames.values()].filter((x) => doc.assignments[x.prop.meshKey] === part.id && opts.meshNames.has(x.prop.meshKey));
    if (props.length) {
      const posOf = (id: string) => nodePos.get(id)!;
      content.props = [PROPS_HEADER, ...props.map((x) => propRow(x.prop, opts.meshNames.get(x.prop.meshKey)!, x.refs, posOf))];
    }
    const tuningVars = (fullDoc.variables ?? []).filter((v) => v.partId === part.id);
    const partVars: PartVars = Object.fromEntries(tuningVars.map((v) => [v.setting, variableName(part, v.setting)]));
    if (tuningVars.length && nodes.length) content.variables = variablesSection(part, tuningVars);
    if (nodes.length) content.nodes = nodesSection(nodes, slotType, preset, partVars, softening, touching);
    if (part.id === shellPart?.id)
      for (const [f, heavier, withIt] of reinforce) {
        const root = f.all![f.root!]!;
        const table = Array.isArray(root.nodes) ? root.nodes : [['id', 'posX', 'posY', 'posZ']];
        const rows = nodesSection(heavier, slotType, preset, {}, withIt, touching).slice(1);
        root.nodes = [...table, ...endsHere(table), ...(rows as JbeamValue[])];
        rewrite(f.all!, f.root!);
      }
    const hinge = own ? doc.hinges.find((h) => h.partId === part.id) : undefined;
    const posOf = (id: string) => nodePos.get(id);
    if (beams.length) content.beams = beamsSection(part, beams, preset, settings.attachment, hinge, posOf, partVars, glass, softening, shell, hinge ? ridingNodes(doc, part.id) : [], (id) => gameOwn.has(id));
    const fromGame = nodes.length > 0 && nodes.every((n) => n.asInGame);
    const aero = partAero(part.taxonomyId, settings, fromGame) ?? undefined;
    // Set by hand on a panel from the game: instead of what its triangles said.
    const wind = fromGame && settings.aero && settings.aero.mode !== 'auto' ? new Set(['liftCoef', 'stallAngle', 'dragCoef']) : null;
    const blown = wind ? tris.map((t) => (t.options ? { ...t, options: Object.fromEntries(Object.entries(t.options).filter(([k]) => !wind.has(k))) } : t)) : tris;
    // A seat's triangles wrap its mesh's hull, where the occupant sits: they would push the body out.
    // A game car's own are as its makers drew them.
    if (tris.length && (!occupants.length || fromGame)) content.triangles = trianglesSection(blown, slotType, preset, aero && { ...aero, pos: posOf, downforce: partVars.downforce });
    if (hinge && nodes.length) Object.assign(content, hingeSections(doc, part, hinge, nodes));
    const rams = (fullDoc.hydros ?? []).filter((h) => h.partId === part.id && nodePos.has(h.id1) && nodePos.has(h.id2));
    if (rams.length) content.hydros = hydrosSection(rams, softening);
    const clickable = (doc.triggers ?? []).filter((t) => t.partId === part.id);
    if (clickable.length) {
      const on = triggerNodes(doc, part.id);
      if (on.length >= 3) addTriggers(content, clickable, on);
    }
    const scripted = opts.scripts?.get(part.id);
    if (scripted) {
      const rows = Array.isArray(content.controller) ? (content.controller) : [['fileName']];
      content.controller = [...rows, ...(scripted.rows as unknown as WritableValue[])];
      for (const [k, v] of Object.entries(scripted.sections)) {
        if (k === 'actionsEnabled') content[k] = mergeSection(content[k] as JbeamValue | undefined, v as JbeamValue);
        else if (!(k in content)) content[k] = v as WritableValue;
      }
    }
    // The systems this part carries, after what it has of its own.
    for (const system of systems) {
      if (system.partId !== part.id) continue;
      for (const [name, section] of Object.entries(system.sections)) {
        const ready = name in OWN_EDITORS ? null : withExportedMeshes(section, meshInMod);
        if (ready !== null) content[name] = mergeSection(content[name] as JbeamValue | undefined, ready);
      }
    }
    const doc1: WritableObject = { [part.name]: content };
    files.push({ file: `${part.name}.jbeam`, part: part.name, text: serializeJbeam(doc1) });
  }
  // What the game's borrowed parts expect from a car's own main part: the drive controller, fuel
  // or batteries, tuning variables they use. Added once every part is known.
  const extra = mainAdditions(
    files.filter((f) => f.part !== slug).map((f) => f.text),
    !!pt?.engine && !!opts.suspensions?.[pt.engine.setId],
    pt?.fuelL,
  );
  const mainPart = main[slug] as WritableObject;
  if (extra.controller) mainPart.controller = extra.controller;
  if (extra.energyStorage) {
    mainPart.energyStorage = extra.energyStorage;
    for (const [name, section] of Object.entries(extra.storages)) mainPart[name] = section;
  }
  if (extra.variables.length) mainPart.variables = [['name', 'type', 'unit', 'category', 'default', 'min', 'max', 'title', 'description'], ...extra.variables] as WritableValue;
  const mainFile = files.find((f) => f.part === slug);
  if (mainFile) mainFile.text = serializeJbeam(main);
  return files;
}

/** Hydraulic rams: the game's hydros table, each row with its input and motion as inline options. */
function hydrosSection(rams: readonly Hydro[], soft: Softening): WritableValue[] {
  return [
    ['id1:', 'id2:'],
    ...rams.map((h) => [
      h.id1,
      h.id2,
      {
        inputSource: h.input,
        inputFactor: num(h.inputFactor),
        inRate: num(h.inRate),
        outRate: num(h.outRate),
        inLimit: num(h.inLimit),
        outLimit: num(h.outLimit),
        beamSpring: softenedValue(h.spring, soft.rams.get(h)?.k ?? 1),
        beamDamp: softenedValue(h.damp, soft.rams.get(h)?.c ?? 1),
        beamDeform: Math.round(h.strength * 0.5),
        beamStrength: h.strength,
      },
    ]),
  ];
}

/** c·Δt/m an end stop may reach (a step's velocity change diverges at 2). */
const STOP_DAMP_RATIO = 1.5;

/** Spring or damping set by hand on a beam (its row options): never eased. */
const handSet = (b: StructBeam) => !!b.options && ('beamSpring' in b.options || 'beamDamp' in b.options);

/** A foreign part's beams, as springs on their two nodes (numbers only: a $variable is left out). */
function foreignBeams(part: JbeamObject): StabiliseBeam[] {
  if (!part.beams) return [];
  try {
    return readTable(part.beams).records.flatMap((r) => {
      const type = typeof r.options.beamType === 'string' ? r.options.beamType : '|NORMAL';
      if (type.includes('BOUNDED') || type.includes('HYDRO') || type.includes('PRESSURED')) return [];
      const spring = typeof r.options.beamSpring === 'number' ? r.options.beamSpring : r.options.beamSpring === undefined ? 4_300_000 : 0;
      const damp = typeof r.options.beamDamp === 'number' ? r.options.beamDamp : r.options.beamDamp === undefined ? 580 : 0;
      const id1 = r.values['id1:'];
      const id2 = r.values['id2:'];
      return typeof id1 === 'string' && typeof id2 === 'string' ? [{ id1, id2, spring, damp, fixed: true }] : [];
    });
  } catch {
    return [];
  }
}

/**
 * Every exported beam and node together, eased so no node is past what the game's 2000 Hz step holds
 * (see proxy/stability.ts). Our beams soften; the game's and hand-set ones stay, and their nodes get weight.
 */
function softenForGame(doc: Doc, tax: TaxonomyLookup, ownNodes: (part: Part) => StructNode[], foreign: readonly { slot: string; parts: readonly JbeamObject[]; asInGame?: boolean }[], hydros: readonly Hydro[], variables: readonly TuningVar[]): Softening & { softened: number; addedKg: number } {
  const weights = new Map<string, number>();
  const lightestOf = new Map<string, number>();
  const ours: StructBeam[] = [];
  const list: StabiliseBeam[] = [];
  const pos = new Map<string, [number, number, number]>();
  for (const n of doc.nodes) if (!pos.has(n.id)) pos.set(n.id, n.pos);
  const beamsOf = new Map<string, StructBeam[]>();
  for (const b of doc.beams) {
    const l = beamsOf.get(b.partId);
    if (l) l.push(b);
    else beamsOf.set(b.partId, [b]);
  }
  for (const part of doc.parts) {
    const entry = tax.entry(part.taxonomyId);
    const nodes = entry ? ownNodes(part) : [];
    if (!entry || !nodes.length) continue;
    // Adjustable in the game: it has to hold with the weight slider at its lowest and the stiffness at its highest.
    const stiffest = Math.max(1, ...variables.filter((x) => x.partId === part.id && x.setting === 'stiffness').map((x) => x.max));
    const lightest = Math.min(1, ...variables.filter((x) => x.partId === part.id && x.setting === 'mass').map((x) => Math.max(0.01, x.min)));
    // Variants share node names (one is fitted at a time): the lightest decides.
    for (const n of nodes) {
      weights.set(n.id, Math.min(weights.get(n.id) ?? Infinity, n.weight * lightest));
      if (lightest < 1) lightestOf.set(n.id, Math.min(lightestOf.get(n.id) ?? 1, lightest));
    }
    const settings = partSettings(doc, part, entry);
    const preset = materialDefaults(entry, part.constructionMaterial).beamPreset;
    const hinge = doc.hinges.find((h) => h.partId === part.id);
    for (const b of beamsOf.get(part.id) ?? []) {
      const p1 = pos.get(b.id1);
      const p2 = pos.get(b.id2);
      const bound = b.kind === 'limit' && hinge && p1 && p2 ? limiterBound(p1, p2, hinge.axis, hinge.openAngle * hinge.direction) : 1;
      const v = beamPhysics(b.kind, preset, settings.attachment, part.name, hinge, bound);
      if (v.beamType === 'BOUNDED') continue;
      const own = b.options ?? {};
      const spring = (typeof own.beamSpring === 'number' ? own.beamSpring : v.beamSpring) * (b.kind === 'edge' || b.kind === 'brace' ? stiffest : 1);
      const damp = typeof own.beamDamp === 'number' ? own.beamDamp : v.beamDamp;
      ours.push(b);
      list.push({ id1: b.id1, id2: b.id2, spring, damp, fixed: handSet(b) || b.kind === 'strut' });
    }
  }
  // Alternatives of one slot are never fitted together: per node, the one that loads it most counts, not their sum
  // (fifteen engines' mounts summed onto the same nodes had the body weigh 2.7 t).
  const added = foreign.filter((f) => !f.asInGame);
  const slots = [...new Set(added.map((f) => f.slot))];
  const foreignList = slots.flatMap((slot) => heaviestPerNode(added.filter((f) => f.slot === slot).map((f) => f.parts.flatMap(foreignBeams)), new Set(weights.keys())));
  const ramList = hydros.map((h) => ({ id1: h.id1, id2: h.id2, spring: h.spring, damp: h.damp, fixed: false }));
  // A node the game was running with these very beams holds as it is; one that something else now pulls on may not.
  const loaded = new Set([...list.filter((b) => !b.fixed), ...ramList, ...foreignList].flatMap((b) => [b.id1, b.id2]));
  const asInGame = new Set(doc.nodes.filter((n) => n.asInGame && !loaded.has(n.id)).map((n) => n.id));
  const r = stabilise(asInGame.size ? new Map([...weights].filter(([id]) => !asInGame.has(id))) : weights, [...list, ...ramList, ...foreignList]);
  // One the game was already running past our limit keeps running as long as weight and load grow together: it needs its
  // share of what is added, not the weight a plain solver would want for all of it (three more engines to choose put
  // 386 kg on the 200BX's body). Already lighter than that, it's left at what the limit asks.
  const onNode = (beams: readonly StabiliseBeam[]) => {
    const sum = new Map<string, { k: number; c: number }>();
    for (const b of beams) for (const id of [b.id1, b.id2]) {
      const s = sum.get(id) ?? { k: 0, c: 0 };
      sum.set(id, { k: s.k + b.spring, c: s.c + b.damp });
    }
    return sum;
  };
  const was = onNode(list);
  const more = onNode([...ramList, ...foreignList]);
  for (const n of doc.nodes) {
    const [w, now, s, x] = [weights.get(n.id), r.weights.get(n.id), was.get(n.id), more.get(n.id)];
    if (!n.asInGame || w === undefined || now === undefined || !s || !x || s.k <= 0) continue;
    const grown = w * Math.max(1 + x.k / s.k, s.c > 0 ? 1 + x.c / s.c : x.c > 0 ? Infinity : 1);
    if (grown < now) r.weights.set(n.id, Math.ceil(grown * 1000) / 1000);
  }
  for (const [id, x] of lightestOf) if (r.weights.has(id)) r.weights.set(id, Math.ceil((r.weights.get(id)! / x) * 1000) / 1000);
  const beams = new Map<StructBeam, { k: number; c: number }>();
  ours.forEach((b, i) => {
    const k = r.springScale[i]!;
    const c = r.dampScale[i]!;
    if (k < 1 || c < 1) beams.set(b, { k, c });
  });
  const rams = new Map(hydros.map((h, i) => [h, { k: r.springScale[ours.length + i]!, c: r.dampScale[ours.length + i]! }]));
  return { beams, rams, weights: r.weights, weightOf: (id) => r.weights.get(id) ?? (weights.has(id) ? weights.get(id)! / (lightestOf.get(id) ?? 1) : undefined), softened: r.softened, addedKg: [...r.weights].reduce((s, [id, w]) => s + Math.max(0, w - (weights.get(id) ?? w)), 0) };
}

/**
 * The latch coupler, handle triggers and the input action wiring of a hinged
 * part, in the form the stock doors use (advancedCouplerControl + triggers2).
 */
function hingeSections(doc: Doc, part: Part, hinge: Hinge, nodes: readonly StructNode[]): Record<string, WritableValue> {
  const ids = hingeIds(doc, part.id);
  const out: Record<string, WritableValue> = {};
  const coupler = couplerOf(hinge);
  const kind = latchKindOf(part.taxonomyId);
  const latch = latchEvents(kind, doc.features?.sound?.latch[kind]);
  // A game car's latch keeps its own sounds, unless others were picked.
  const ownSounds = (said: LatchSaid | undefined) => {
    const { reach: _, pairs: __, force: ___, openWhen: ____, first: _____, ...sounds } = said ?? {};
    return doc.features?.sound?.latch[kind] ? {} : sounds;
  };
  const has = new Set(doc.nodes.map((n) => n.id));
  /** The other places a game car's latch holds at, let go and caught with the first. */
  const pairsOf = (said: LatchSaid | undefined) => (said?.pairs ?? []).filter((p) => p.nodes.every((id) => has.has(id)));
  /** The two nodes the game pushes between, where it said and they're still there. */
  const forceAt = (said: { force?: [string, string] } | undefined, otherwise: readonly string[]) => (said?.force?.every((id) => has.has(id)) ? said.force : otherwise);
  /** As the game lists the two: it looks for the catch from the first, and pushes on that side. */
  const inOrder = (said: LatchSaid | undefined, [a, b]: readonly [string, string]): [string, string] => (said?.first === b ? [b, a] : [a, b]);
  const openWhen = (said: LatchSaid | undefined): Record<string, WritableValue> => (said?.openWhen?.length ? { openForceConditions: [['advancedCouplerControlName', 'requiredStates'], ...said.openWhen.map((w) => [w.latch, w.states])] } : {});
  if (ids.latchPart && ids.latchBody) {
    // Between which nodes the game pushes it open and shut: the latch's own two are in one place.
    const byId = new Map(doc.nodes.map((n) => [n.id, n]));
    const pop = doc.beams.find((b) => b.partId === part.id && b.kind === 'popopen');
    const own = nodes.filter((n) => !/(h1|h2|lt|lb)\d*$/.test(n.id) && n.id !== ids.latchPart && n.id !== ids.latchBody);
    const from = pop ? { body: byId.get(pop.id1), part: byId.get(pop.id2) } : pushPair(hinge, own, doc.nodes.filter((n) => n.partId === part.parentPartId));
    // A car opened from the game pushes on the latch itself, as hard and as long as the game does.
    const force = !hinge.push && from?.body && from.part ? [from.body.id, from.part.id] : [...(hinge.push ? forceAt(hinge.said, inOrder(hinge.said, [ids.latchBody, ids.latchPart])) : [ids.latchBody, ids.latchPart])];
    const riding = ridingNodes(doc, part.id);
    const push = hinge.push ? { force: hinge.push[0], seconds: hinge.push[1] } : openingPush(hinge, riding, from?.part?.pos ?? hinge.latch);
    const strutBeams = doc.beams.filter((b) => b.partId === part.id && b.kind === 'strut').flatMap((b) => {
      const [p, q] = [byId.get(b.id1)?.pos, byId.get(b.id2)?.pos];
      return p && q ? [{ part: p, body: q, set: b.options }] : [];
    });
    // The pull that shuts it works against the struts as they are written: one set by hand counts as set.
    const struts = strutBeams.map(({ set, ...s }) => {
      const fitted = strutValues(hinge, riding, s.part, s.body, strutBeams.length);
      const { beamSpring, beamPrecompression } = set ?? {};
      return { ...s, spring: typeof beamSpring === 'number' ? beamSpring : fitted.spring, precompression: typeof beamPrecompression === 'number' ? beamPrecompression : fitted.precompression };
    });
    const shut = hinge.push ? { force: hinge.push[2], seconds: hinge.push[3] } : closingPush(hinge, riding, from?.body && from.part ? { part: from.part.pos, body: from.body.pos } : null, struts);
    out.controller = [['fileName'], ['advancedCouplerControl', { name: coupler }]];
    out[coupler] = {
      couplerNodes: [
        ['cid1', 'cid2', 'autoCouplingStrength', 'autoCouplingRadius', 'autoCouplingLockRadius', 'autoCouplingSpeed', 'couplingStartRadius', 'breakGroup', 'forceCid1', 'forceCid2'],
        [...inOrder(hinge.said, [ids.latchBody, ids.latchPart]), hinge.latchStrength, hinge.autoLatch ? (hinge.said?.reach?.[0] ?? 0.01) : 0, ...(hinge.said?.reach?.slice(1) ?? [0.005, 0.2, 0.1]), `${part.name}_latch`, force[0]!, force[1]!],
        ...pairsOf(hinge.said).map((p) => [...p.nodes, p.strength, hinge.autoLatch ? (hinge.said?.reach?.[0] ?? 0.01) : 0, ...(hinge.said?.reach?.slice(1) ?? [0.005, 0.2, 0.1]), `${part.name}_latch`, ...(hinge.push ? forceAt(p, p.nodes) : p.nodes)]),
      ],
      groupType: 'autoCoupling',
      attachSoundVolume: 1,
      detachSoundVolume: 1,
      'soundNode:': [ids.latchPart, ...pairsOf(hinge.said).map((p) => p.nodes[1])],
      attachSoundEvent: latch.attach,
      detachSoundEvent: hinge.moreLatches?.length ? latch.release : latch.detach,
      breakSoundEvent: '',
      ...ownSounds(hinge.said),
      openForceMagnitude: push.force,
      openForceDuration: push.seconds,
      closeForceMagnitude: shut.force,
      closeForceDuration: shut.seconds,
      ...openWhen(hinge.said),
    };
  }
  // Trigger ids: the action for the first outside handle (the stock convention), _int for inside, numbered after that.
  const used = new Map<string, number>();
  const triggers = hinge.handles.map((h) => {
    const t = triggerFrame(nodes, h.pos);
    const base = h.inside ? `${hinge.action}_int` : hinge.action;
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    const id = n === 1 ? base : `${base}${n}`;
    const size = h.inside ? { x: 0.12, y: 0.03, z: 0.08 } : { x: 0.16, y: 0.03, z: 0.05 };
    return { id, row: [id, t.ref, t.x, t.y, 'box', size, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, t.offset] as WritableValue[] };
  });
  if (triggers.length) {
    out.triggers2 = [TRIGGERS_HEADER, ...triggers.map((t) => t.row)];
    out.triggerEventLinks2 = [['triggerId:triggers2', 'triggerInput', 'inputAction'], ...triggers.map((t) => [t.id, 'action0', hinge.action])];
  }
  out.actionsEnabled = [['id'], [hinge.action]];
  for (const m of hinge.moreLatches ?? []) {
    if (m.name in out || !m.nodes.every((id) => doc.nodes.some((n) => n.id === id))) continue;
    out.controller = [...((out.controller as WritableValue[] | undefined) ?? [['fileName']]), ['advancedCouplerControl', { name: m.name }]];
    out[m.name] = {
      couplerNodes: [
        ['cid1', 'cid2', 'autoCouplingStrength', 'autoCouplingRadius', 'autoCouplingLockRadius', 'autoCouplingSpeed', 'couplingStartRadius', 'breakGroup', 'forceCid1', 'forceCid2'],
        [...inOrder(m.said, m.nodes), m.strength, ...(m.said?.reach ?? [0.01, 0.005, 0.2, 0.1]), `${part.name}_latch`, ...forceAt(m.said, inOrder(m.said, m.nodes))],
        ...pairsOf(m.said).map((p) => [...p.nodes, p.strength, ...(m.said?.reach ?? [0.01, 0.005, 0.2, 0.1]), `${part.name}_latch`, ...forceAt(p, p.nodes)]),
      ],
      groupType: 'autoCoupling',
      attachSoundVolume: 0,
      detachSoundVolume: 1,
      'soundNode:': [m.nodes[1]],
      attachSoundEvent: latch.attach,
      detachSoundEvent: latch.detach,
      breakSoundEvent: '',
      ...ownSounds(m.said),
      openForceMagnitude: m.push[0],
      openForceDuration: m.push[1],
      closeForceMagnitude: m.push[2],
      closeForceDuration: m.push[3],
      ...openWhen(m.said),
    };
    out.actionsEnabled = [...(out.actionsEnabled), [m.name.replace(/Coupler$/, '')]];
  }
  return out;
}

/**
 * A trigger box is placed relative to three of the part's nodes: the
 * reference node, one towards its X and one towards its Y. The box centre is
 * the handle position in that frame.
 */
const TRIGGERS_HEADER = ['id', 'idRef:', 'idX:', 'idY:', 'type', 'size', 'baseRotation', 'rotation', 'translation', 'baseTranslation'];

/**
 * The part's own triggers (JBeam Forge's Triggers workspace), added to any
 * its hinge wrote. Each box is placed in the frame of three nodes near it;
 * its size there covers the box as turned on the car.
 */
function addTriggers(content: Record<string, WritableValue>, triggers: readonly Trigger[], nodes: readonly StructNode[]): void {
  const rows = (Array.isArray(content.triggers2) ? content.triggers2.slice(1) : []) as WritableValue[][];
  const links = (Array.isArray(content.triggerEventLinks2) ? content.triggerEventLinks2.slice(1) : []) as WritableValue[][];
  const taken = new Set(rows.map((r) => (typeof r[0] === 'string' ? r[0] : '')));
  for (const t of triggers) {
    let id = t.id;
    for (let i = 2; taken.has(id); i++) id = `${t.id}${i}`;
    taken.add(id);
    const f = triggerFrame(nodes, t.pos);
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (const c of triggerCorners(t)) {
      const d = [c[0] - f.origin[0]!, c[1] - f.origin[1]!, c[2] - f.origin[2]!];
      f.axes.forEach((ax, k) => {
        const v = d[0]! * ax[0]! + d[1]! * ax[1]! + d[2]! * ax[2]!;
        lo[k] = Math.min(lo[k]!, v);
        hi[k] = Math.max(hi[k]!, v);
      });
    }
    const size = { x: num(hi[0]! - lo[0]!), y: num(hi[1]! - lo[1]!), z: num(hi[2]! - lo[2]!) };
    const centre = { x: num((hi[0]! + lo[0]!) / 2), y: num((hi[1]! + lo[1]!) / 2), z: num((hi[2]! + lo[2]!) / 2) };
    rows.push([id, f.ref, f.x, f.y, 'box', size, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, centre]);
    links.push([id, 'action0', linkedAction(t.action)], ...Object.entries(t.also ?? {}).map(([input, action]) => [id, input, linkedAction(action)]));
  }
  content.triggers2 = [TRIGGERS_HEADER, ...rows];
  content.triggerEventLinks2 = [['triggerId:triggers2', 'triggerInput', 'inputAction'], ...links];
}

/**
 * The nodes a part's click-points sit on: its own, or with too few of those what moves with it. A
 * door of the game's can be one node, the rest being its door panel's; a sun visor has none, and sits on the body.
 */
export function triggerNodes(doc: Pick<Project, 'parts' | 'nodes'>, partId: string): StructNode[] {
  const on = new Set([partId]);
  const nodes = () => doc.nodes.filter((n) => on.has(n.partId));
  if (nodes().length >= 3) return nodes();
  for (let grew = true; grew; ) {
    grew = false;
    for (const p of doc.parts) if (p.parentPartId && on.has(p.parentPartId) && !p.variantOf && !on.has(p.id)) grew = !!on.add(p.id);
  }
  let up = doc.parts.find((p) => p.id === partId)?.parentPartId;
  for (let i = 0; nodes().length < 3 && up && i < 64; i++) {
    on.add(up);
    up = doc.parts.find((p) => p.id === up)?.parentPartId;
  }
  return nodes();
}

function triggerFrame(nodes: readonly StructNode[], at: readonly number[]): { ref: string; x: string; y: string; offset: JbeamObject; origin: readonly number[]; axes: number[][] } {
  const byDist = [...nodes].sort((a, b) => Math.hypot(a.pos[0] - at[0]!, a.pos[1] - at[1]!, a.pos[2] - at[2]!) - Math.hypot(b.pos[0] - at[0]!, b.pos[1] - at[1]!, b.pos[2] - at[2]!));
  const ref = byDist[0]!;
  const sub = (p: readonly number[], q: readonly number[]) => [p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!];
  const norm = (v: number[]) => {
    const l = Math.hypot(v[0]!, v[1]!, v[2]!) || 1;
    return v.map((c) => c / l);
  };
  const dot = (a: number[], b: number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
  // X towards the next node; Y towards the first node that isn't along X.
  const xNode = byDist.find((n) => n !== ref && Math.hypot(...sub(n.pos, ref.pos)) > 0.02) ?? byDist[1]!;
  const ex = norm(sub(xNode.pos, ref.pos));
  const yNode = byDist.find((n) => n !== ref && n !== xNode && Math.abs(dot(norm(sub(n.pos, ref.pos)), ex)) < 0.9) ?? byDist[2]!;
  const yRaw = sub(yNode.pos, ref.pos);
  const ey = norm(yRaw.map((c, i) => c - dot(yRaw, ex) * ex[i]!));
  const ez = [ex[1]! * ey[2]! - ex[2]! * ey[1]!, ex[2]! * ey[0]! - ex[0]! * ey[2]!, ex[0]! * ey[1]! - ex[1]! * ey[0]!];
  const d = sub(at, ref.pos);
  return { ref: ref.id, x: xNode.id, y: yNode.id, offset: { x: num(dot(d, ex)), y: num(dot(d, ey)), z: num(dot(d, ez)) }, origin: ref.pos, axes: [ex, ey, ez] };
}

/** Chase camera sized from the body (official Sunburst: distance 5.1 for a ~4.3 m car). */
function cameraFor(nodes: readonly StructNode[]): JbeamObject {
  const ys = nodes.map((n) => n.pos[1]);
  const zs = nodes.map((n) => n.pos[2]);
  const length = ys.length ? Math.max(...ys) - Math.min(...ys) : 4;
  const height = zs.length ? Math.max(...zs) - Math.min(...zs) : 1.4;
  return { distance: num(Math.max(3, length * 1.2)), offset: { x: 0, y: 0, z: num(height * 0.3) }, distanceMin: 2, fov: 65 };
}

export { JbeamComment };
export type { JbeamValue };
