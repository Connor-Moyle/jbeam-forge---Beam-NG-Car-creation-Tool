import type { Part, Project, VehicleConfig } from '../project/schema';
import { partPrice } from '../parts/materials';
import { pcPaints, type GamePaint } from '../paints/paints';
import { isGameWheelPart, slotRows } from '../suspension/options';
import { designName } from '../powertrain/design';
import { firstSlotType } from '../jbeam/slots';
import { axleTag, axleTags, bodyPart, engineSlotType, engineTags, gearboxSlotType, gearboxTags, isEmptyPart, SET_KINDS, slotTypeOf, variableName, type SuspensionSetData, type TaxonomyLookup } from './jbeam';

/**
 * Vehicle configurations (Phase 13): the slots a player can fill, what a
 * configuration puts in each (the default where it doesn't say), and which
 * parts end up on the car. Written out as the game's .pc files.
 */

type Doc = Pick<Project, 'meta' | 'parts' | 'variables'> & Partial<Pick<Project, 'axles' | 'assignments' | 'paints' | 'powertrain' | 'baseVars' | 'baseParts'>>;
/** Fitted suspensions' jbeam by set id: each fitted axle becomes a slot a configuration can leave empty. */
type Sets = Readonly<Record<string, Pick<SuspensionSetData, 'parts' | 'root' | 'options'>>>;

export interface SlotChoice {
  slotType: string;
  /** The slot's name in the menu (its default part's). */
  label: string;
  /** Slot type of the part this slot hangs on; null for top-level slots. */
  parent: string | null;
  depth: number;
  options: { name: string; label: string }[];
  /** The default part's name. */
  defaultPart: string;
  /** The body: can't be left empty. */
  core: boolean;
  /** A fitted axle's slot: the project parts standing in for its suspension. */
  setPartIds?: string[];
  /** A slot of fitted sets (the engines): each option's project parts, only on the car when it's chosen. */
  optionPartIds?: Record<string, string[]>;
}

/** The parts a configuration chooses between: the project's own, with something in them. */
function livePart(doc: Pick<Project, 'parts'> & Partial<Pick<Project, 'assignments' | 'nodes' | 'ignoredMeshes'>>, tax: TaxonomyLookup): Part[] {
  const full = { ...doc, nodes: doc.nodes ?? [] };
  return doc.parts.filter((p) => tax.entry(p.taxonomyId) && !SET_KINDS.has(p.taxonomyId) && !isEmptyPart(full, p));
}

/** Every slot, in menu order (parents before their children). */
export function slotChoices(doc: Pick<Project, 'parts'> & Partial<Pick<Project, 'meta' | 'axles' | 'assignments' | 'powertrain' | 'nodes' | 'ignoredMeshes'>>, tax: TaxonomyLookup, sets?: Sets): SlotChoice[] {
  const parts = livePart(doc, tax);
  const bases = parts.filter((p) => !p.variantOf);
  const byId = new Map(parts.map((p) => [p.id, p]));
  const body = bodyPart({ parts }, tax);
  const out: SlotChoice[] = [];
  const visit = (base: Part, depth: number, parent: string | null) => {
    const slotType = slotTypeOf(parts, base);
    const variants = parts.filter((p) => p.id === base.id || p.variantOf === base.id);
    out.push({ slotType, label: base.displayName, parent, depth, options: variants.map((v) => ({ name: v.name, label: v.displayName })), defaultPart: base.name, core: base.id === body?.id });
    const kids = bases.filter((c) => c.parentPartId && variants.some((v) => v.id === c.parentPartId));
    for (const k of kids) visit(k, depth + 1, slotType);
  };
  for (const root of bases.filter((p) => !p.parentPartId || !byId.has(p.parentPartId))) visit(root, 0, null);
  // Fitted axles hang on the body: a configuration can leave one off (a 4-wheel version of a 6-wheeler).
  const axles: SlotChoice[] = [];
  (doc.axles ?? []).forEach((axle, i) => {
    const data = axle.fitted && sets?.[axle.fitted.setId];
    if (!axle.fitted || !data || !doc.meta) return;
    const rootSlot = firstSlotType(data.parts[data.root]) || data.root;
    const prefix = `${doc.meta.slug}_${axleTag(i)}_`;
    const partsOf = (sourceId: string) => [...new Set(Object.entries(doc.assignments ?? {}).flatMap(([k, id]) => (k.startsWith(`${sourceId}:`) ? [id] : [])))];
    // The other suspensions on the axle: each option's project parts, only on the car when it's chosen.
    const tags = axleTags(axle, i);
    const options = [axle.fitted, ...(axle.alternates ?? [])].flatMap((s) => {
      const d = sets[s.setId];
      return d ? [{ name: `${doc.meta!.slug}_${tags.get(s.sourceId) ?? axleTag(i)}_${d.root}`, label: `${s.vehicle} ${s.name}`, ids: partsOf(s.sourceId) }] : [];
    });
    axles.push({
      slotType: `${prefix}${rootSlot}`,
      label: `${axle.name} suspension`,
      parent: body ? slotTypeOf(parts, body) : null,
      depth: 1,
      options: options.map((o) => ({ name: o.name, label: o.label })),
      defaultPart: `${prefix}${data.root}`,
      core: false,
      setPartIds: partsOf(axle.fitted.sourceId),
      ...(options.length > 1 ? { optionPartIds: Object.fromEntries(options.map((o) => [o.name, o.ids])) } : {}),
    });
  });
  // More than one engine: a slot choosing between them.
  const pt = doc.powertrain;
  const engineData = pt?.engine && sets?.[pt.engine.setId];
  if (pt?.engine && engineData && pt.alternates?.length && doc.meta) {
    const partsOf = (sourceId: string) => [...new Set(Object.entries(doc.assignments ?? {}).flatMap(([k, id]) => (k.startsWith(`${sourceId}:`) ? [id] : [])))];
    const tags = engineTags(pt);
    const engines = [pt.engine, ...pt.alternates].flatMap((e) => {
      const data = sets[e.setId];
      return data ? [{ name: `${doc.meta!.slug}_${tags.get(e.sourceId) ?? 'E'}_${data.root}`, label: e.edits?.design ? designName(e.edits.design) : `${e.vehicle} ${e.name}`, ids: partsOf(e.sourceId) }] : [];
    });
    axles.push({
      slotType: engineSlotType(doc.meta.slug),
      label: 'Engine',
      parent: body ? slotTypeOf(parts, body) : null,
      depth: 1,
      options: engines.map((e) => ({ name: e.name, label: e.label })),
      defaultPart: engines[0]!.name,
      core: false,
      optionPartIds: Object.fromEntries(engines.map((e) => [e.name, e.ids])),
    });
  }
  // And the same for gearboxes.
  if (pt?.gearbox && pt.gearboxes?.length && sets?.[pt.gearbox.setId] && doc.meta) {
    const tags = gearboxTags(pt);
    const boxes = [pt.gearbox, ...pt.gearboxes].flatMap((g) => {
      const data = sets[g.setId];
      const ids = [...new Set(Object.entries(doc.assignments ?? {}).flatMap(([k, id]) => (k.startsWith(`${g.sourceId}:`) ? [id] : [])))];
      return data ? [{ name: `${doc.meta!.slug}_${tags.get(g.sourceId) ?? 'G'}_${data.root}`, label: `${g.vehicle} ${g.name}`, ids }] : [];
    });
    axles.push({
      slotType: gearboxSlotType(doc.meta.slug),
      label: 'Gearbox',
      parent: body ? slotTypeOf(parts, body) : null,
      depth: 1,
      options: boxes.map((b) => ({ name: b.name, label: b.label })),
      defaultPart: boxes[0]!.name,
      core: false,
      optionPartIds: Object.fromEntries(boxes.map((b) => [b.name, b.ids])),
    });
  }
  const at = body ? out.findIndex((s) => s.core) + 1 : out.length;
  out.splice(at, 0, ...axles);
  return out;
}

export interface PcFile {
  format: 2;
  model: string;
  parts: Record<string, string>;
  vars: Record<string, number>;
  /** The three paint slots (only when the project has paints). */
  paints?: GamePaint[];
}

/**
 * What's in the slots of the game's own wheels (the tyre, the hubcap): those wheels stay the game's,
 * so a tyre other than the wheel's usual one is said in the configuration, the way the game's do.
 */
export function wheelPicks(doc: Partial<Pick<Project, 'meta' | 'axles'>>, sets: Sets | undefined, chosen: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = {};
  (doc.axles ?? []).forEach((axle, i) => {
    const tags = axleTags(axle, i);
    const fittings = [axle.fitted, ...(axle.alternates ?? [])].flatMap((f) => {
      const data = f && sets?.[f.setId];
      return f && data && doc.meta ? [{ f, data, prefix: `${doc.meta.slug}_${f === axle.fitted ? axleTag(i) : (tags.get(f.sourceId) ?? axleTag(i))}_` }] : [];
    });
    const fitted = new Set(Object.values(chosen));
    const on = fittings.find((x) => fitted.has(`${x.prefix}${x.data.root}`));
    if (!on) return;
    const declared = new Set([...Object.entries(on.data.parts), ...Object.entries(on.data.options?.parts ?? {})].filter(([n, b]) => !isGameWheelPart(b, n, on.data.options?.ownWheels)).flatMap(([, b]) => slotRows(b).map((r) => r.key)));
    for (const [slot, c] of Object.entries(on.f.choices ?? {})) {
      if (declared.has(slot)) continue;
      const own = on.data.parts[c.default] ?? on.data.options?.parts[c.default];
      out[slot] = own && !isGameWheelPart(own, c.default, on.data.options?.ownWheels) ? `${on.prefix}${c.default}` : c.default;
    }
  });
  return out;
}

/** A configuration as a .pc: every slot's part (defaults where the config says nothing), and its values. */
export function resolveConfig(doc: Doc, tax: TaxonomyLookup, config: VehicleConfig | null, sets?: Sets): PcFile {
  const parts: Record<string, string> = { ...doc.baseParts };
  for (const slot of slotChoices(doc, tax, sets)) parts[slot.slotType] = slot.defaultPart;
  if (config) for (const [slot, name] of Object.entries(config.parts)) if (slot in parts) parts[slot] = name;
  Object.assign(parts, wheelPicks(doc, sets, parts));
  return { format: 2, model: doc.meta.slug, parts, vars: { ...doc.baseVars, ...(config?.vars ?? {}) }, ...(doc.paints ? pcPaints({ paints: doc.paints }, config) : {}) };
}

/** The parts a configuration puts on the car (a part counts only when every slot above it is filled). */
export function includedParts(doc: Pick<Project, 'parts'> & Partial<Pick<Project, 'meta' | 'axles' | 'assignments' | 'powertrain' | 'nodes' | 'ignoredMeshes'>>, tax: TaxonomyLookup, pc: PcFile, sets?: Sets): Set<string> {
  const parts = livePart(doc, tax);
  const byId = new Map(parts.map((p) => [p.id, p]));
  const chosen = (p: Part) => pc.parts[slotTypeOf(parts, p)] === p.name;
  const out = new Set<string>();
  for (const p of parts) {
    let ok = chosen(p);
    for (let cur = p.parentPartId ? byId.get(p.parentPartId) : undefined, guard = 0; ok && cur && guard < 64; guard++) {
      // Any variant of the parent slot being fitted is enough.
      const slot = slotTypeOf(parts, cur);
      const fitted = parts.find((x) => slotTypeOf(parts, x) === slot && chosen(x));
      if (!fitted) ok = false;
      cur = fitted?.parentPartId ? byId.get(fitted.parentPartId) : undefined;
    }
    if (ok) out.add(p.id);
  }
  // Fitted sets are on the car unless the configuration leaves their axle empty.
  const slots = slotChoices(doc, tax, sets);
  const offAxles = new Set([
    ...slots.flatMap((s) => (s.setPartIds && !pc.parts[s.slotType] ? s.setPartIds : [])),
    // Engines not chosen in this configuration.
    ...slots.flatMap((s) => Object.entries(s.optionPartIds ?? {}).flatMap(([name, ids]) => (pc.parts[s.slotType] === name ? [] : ids))),
  ]);
  for (const p of doc.parts) if (SET_KINDS.has(p.taxonomyId) && !offAxles.has(p.id)) out.add(p.id);
  return out;
}

/** File name for a configuration: its name, lower-case, words joined by underscores. */
export function configFileName(config: Pick<VehicleConfig, 'name'> | null): string {
  if (!config) return 'default';
  return config.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'config';
}

/** What a configuration's parts cost, added up (the selector's value unless one is set). */
export function partsValue(doc: Pick<Project, 'parts'>, tax: TaxonomyLookup, pc: Pick<PcFile, 'parts'>): number {
  const byName = new Map(doc.parts.map((p) => [p.name, p]));
  return Object.values(pc.parts).reduce((sum, name) => {
    const part = byName.get(name);
    return sum + (part ? partPrice(part, tax.entry(part.taxonomyId)) : 0);
  }, 0);
}

export function configInfoJson(doc: Doc, tax: TaxonomyLookup, pc: PcFile, config: VehicleConfig | null, labels: Record<string, string | number | { min: number; max: number }> = {}): Record<string, string | number | { min: number; max: number }> {
  const value = partsValue(doc, tax, pc);
  return {
    Configuration: config?.name ?? 'Default',
    'Config Type': config?.type || 'Factory',
    Description: config?.description || `${config?.name ?? 'Default'} ${doc.meta.name} configuration.`,
    Value: config?.info?.value ?? value,
    ...labels,
  };
}

/**
 * A .pc file as a configuration of this car (fork): the slot choices that
 * exist here (other cars' slots and parts are skipped and listed), and the
 * values of settings this car has. Paints in a .pc are colours, not this
 * project's paints, so they aren't brought over.
 */
export function configFromPc(doc: Doc, tax: TaxonomyLookup, text: string, name: string, sets?: Sets): { config: Omit<VehicleConfig, 'id'>; skipped: string[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error(`${name} isn't a .pc file (it isn't JSON).`);
  }
  const pc = raw as { parts?: unknown; vars?: unknown; model?: unknown };
  if (!pc || typeof pc !== 'object' || !pc.parts || typeof pc.parts !== 'object') throw new Error(`${name} has no parts list: it isn't a .pc file.`);
  const slots = new Map(slotChoices(doc, tax, sets).map((s) => [s.slotType, s]));
  const known = new Set(doc.variables.flatMap((v) => {
    const part = doc.parts.find((p) => p.id === v.partId);
    return part ? [variableName(part, v.setting)] : [];
  }));
  const parts: Record<string, string> = {};
  const skipped: string[] = [];
  for (const [slot, part] of Object.entries(pc.parts as Record<string, unknown>)) {
    if (typeof part !== 'string') continue;
    const s = slots.get(slot);
    if (!s) {
      if (part) skipped.push(`${slot} → ${part}`);
      continue;
    }
    if (part === s.defaultPart) continue;
    if (part === '' ? s.core : !s.options.some((o) => o.name === part)) {
      skipped.push(`${slot} → ${part || '(empty)'}`);
      continue;
    }
    parts[slot] = part;
  }
  const vars: Record<string, number> = {};
  if (pc.vars && typeof pc.vars === 'object') for (const [k, v] of Object.entries(pc.vars as Record<string, unknown>)) if (typeof v === 'number' && known.has(k)) vars[k] = v;
  const title = name.replace(/\.pc$/i, '').replace(/[_-]+/g, ' ').trim() || 'Imported';
  return { config: { name: title.charAt(0).toUpperCase() + title.slice(1), description: '', type: 'Custom', parts, vars, paints: [null, null, null] }, skipped };
}

/** Where two configurations differ, slot by slot (the parts each puts in). */
export function configDiff(a: PcFile, b: PcFile, slots: readonly SlotChoice[]): { slot: SlotChoice; a: string; b: string }[] {
  const label = (s: SlotChoice, name: string | undefined) => (name === undefined ? s.options.find((o) => o.name === s.defaultPart)?.label ?? s.defaultPart : name === '' ? '(empty)' : (s.options.find((o) => o.name === name)?.label ?? name));
  return slots.flatMap((s) => (a.parts[s.slotType] === b.parts[s.slotType] ? [] : [{ slot: s, a: label(s, a.parts[s.slotType]), b: label(s, b.parts[s.slotType]) }]));
}
