import { hipOf } from '@shared/export/occupants';
import { projectStore } from '@renderer/app/stores/project';
import { useDialogStore } from '@renderer/app/stores/dialogs';
import { useSceneStore } from '@renderer/app/stores/scene';
import { useSettingsStore } from '@renderer/app/stores/settings';
import { useUiStore } from '@renderer/app/stores/ui';
import { confirmImport } from '@renderer/import/importFlow';
import { defaultSettings, stageImport } from '@renderer/import/pipeline';
import { currentTaxonomy, type Taxonomy } from '@renderer/parts/taxonomy';
import { newProject } from '@renderer/project/actions';
import { createPart } from '@shared/parts/ops';
import type { Tune, TuneFound } from '@shared/ingame/tune';
import { fittedTo, recoverHinge } from '@shared/ingame/latches';
import type { Project } from '@shared/project/schema';
import { call } from '@renderer/diagnostics/ipc';
import { finalBundle, openExport, prepareExport } from '@renderer/export/exportFlow';
import { configFileName } from '@shared/export/configs';
import { loadFittedSets, useSetData, useSuspensionCatalogue } from '@renderer/suspension/commands';
import { usePowertrainCatalogue } from '@renderer/powertrain/commands';
import { assignToNewPart } from '@renderer/parts/commands';
import { setPlacement } from '@renderer/import/PlacementDialog';
import { emptyEdits } from '@shared/project/schema';
import { setTrack, setWheels } from '@shared/suspension/wheels';
import { uniqueTriggerId, type Trigger } from '@shared/triggers/schema';
import type { DrivenCar, DrivenGear } from './ownSets';
import type { CheckResult } from '@shared/ingame/checks';
import type { ContentKind } from '@shared/content/manifest';
import type { GameBeam, GameLibraryItem, GameVehicle } from './platform';

/**
 * In the game: open the car being driven as a project. The game has already built it from its
 * configuration, so the structure comes as the game has it (every node and beam with its values,
 * the refNodes); the models are the car's own, and each mesh goes to the part that draws it.
 */

/** An input action's name, as a trigger can run it. */
const ACTION = /^[A-Za-z_][A-Za-z0-9_]{0,79}$/;

type GameForge = typeof window.forge & { ingame?: boolean; game?: { vehicle: () => Promise<GameVehicle | null>; cutCar: (car: GameVehicle) => Promise<DrivenCar> } };

const NODE_ID = /^[A-Za-z][A-Za-z0-9_]*$/;
/** A force; the game's 'FLT_MAX' is one that never breaks. */
const force = (v: unknown) => (v === 'FLT_MAX' ? v : finite(v));
const finite = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e30 ? v : undefined);

/**
 * The part a mesh goes to: the one owning most of the nodes it's bound to in the game. A mesh is
 * often drawn by one part and held by another's nodes (a door's skin on the door panel's nodes),
 * and here a part's meshes ride on its own nodes.
 */
export function meshOwner(car: GameVehicle, flexbody: GameVehicle['flexbodies'][number]): string {
  const bound = new Set(flexbody.nodes ?? []);
  if (!bound.size) return flexbody.part ?? '';
  const count = new Map<string, number>();
  for (const n of car.nodes) if (n.part && n.pos && NODE_ID.test(n.id) && bound.has(n.id)) count.set(n.part, (count.get(n.part) ?? 0) + 1);
  const own = count.get(flexbody.part ?? '') ?? 0;
  const [best, most] = [...count.entries()].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
  // Its own part keeps it unless another holds more of those nodes.
  return !best || most <= own ? (flexbody.part ?? '') : best;
}

/** A two-door's "covet_door_L" is a front door; "…_L" on anything that has a left and a right says which it is. */
export function sideOf(name: string, axis: string | undefined): string | null {
  const side = /_([LR])$/.exec(name)?.[1];
  return !side ? null : axis === 'corner' ? `F${side}` : axis === 'lr' ? side : null;
}

/** By the game's own numbers (2 = metal). */
const NODE_MATERIALS = ['', '', '|NM_METAL', '|NM_PLASTIC', '|NM_RUBBER', '|NM_GLASS', '|NM_WOOD'];

/** What else the game has on a row, as row options. Its node materials are numbers by the time the car is built. */
function own(more: GameVehicle['nodes'][number]['more'], materials: readonly string[] = []): Record<string, number | string | boolean> {
  const out = { ...(more || {}) };
  const material = materials[finite(out.nodeMaterial) ?? -1];
  if (material) out.nodeMaterial = material;
  else delete out.nodeMaterial;
  return out;
}

/** The game's own dummy sitting in a seat: the export seats one itself, so a copied one would be there twice. */
export const isOccupant = (path: string | undefined) => /\/seat_occupant[^/]*\//.test(path ?? '');

/** What sets a node apart from the part's others: a mechanism's point, or one kept from touching. */
export function nodeOptions(n: GameVehicle['nodes'][number]): { options?: Record<string, number | string | boolean> } {
  const options = { ...(n.loose ? { group: '' } : {}), ...(n.collision === false ? { collision: false } : {}), ...(typeof n.selfCollision === 'boolean' ? { selfCollision: n.selfCollision } : {}), ...own(n.more, NODE_MATERIALS) };
  return Object.keys(options).length ? { options } : {};
}

/** The game's numbers for the beam types a row can ask for. Others (hydros, tyres) come over as plain beams. */
const BEAM_TYPES: Record<number, string> = { 1: '|ANISOTROPIC', 2: '|BOUNDED', 7: '|SUPPORT' };

/** A beam's own values as row options: a one-way support or a door's limiter has to stay one. */
export function beamOptions([, , spring, damp, strength, deform, , type, precompression, longBound, shortBound, limitSpring, limitDamp, breakGroup, extras]: GameBeam): Record<string, number | string | boolean> {
  const kind = typeof type === 'number' ? BEAM_TYPES[type] : undefined;
  const all: Record<string, number | string | boolean | undefined> = {
    beamSpring: finite(spring),
    beamDamp: finite(damp),
    beamStrength: force(strength),
    beamDeform: force(deform),
    beamPrecompression: precompression === 1 ? undefined : finite(precompression),
    ...(kind ? { beamType: kind, beamLongBound: finite(longBound), beamShortBound: finite(shortBound), beamLimitSpring: finite(limitSpring), beamLimitDamp: finite(limitDamp) } : {}),
    breakGroup: typeof breakGroup === 'string' && breakGroup && breakGroup.length <= 200 ? breakGroup : undefined,
    ...Object.fromEntries(Object.entries(extras || {}).map(([k, v]) => [k, typeof v === 'number' ? finite(v) : v])),
  };
  return Object.fromEntries(Object.entries(all).filter((e): e is [string, number | string | boolean] => e[1] !== undefined));
}

export { isInGame } from '@renderer/diagnostics/inGame';

/**
 * The car's own suspensions, engine and gearbox, fitted where they were: the copy is the same car,
 * so nothing is moved to suit. Says which kinds went in.
 */
async function fitDrivenGear(gear: DrivenGear): Promise<Set<string>> {
  const done = new Set<string>();
  await useSetData.getState().ensure(gear.sets.map((s) => s.set.id));
  const data = useSetData.getState().data;
  const middle = (id: string) => {
    const wheels = setWheels(data[id]?.parts ?? {});
    return wheels.length ? wheels.reduce((sum, w) => sum + w.centre[1], 0) / wheels.length : null;
  };
  // Front to rear, then the engine, then the gearbox behind it.
  const order = { suspension: 0, engine: 1, gearbox: 2 };
  const sets = gear.sets
    .map((s) => ({ ...s, y: middle(s.set.id) }))
    .filter((s) => s.kind !== 'suspension' || s.y !== null)
    .sort((a, b) => order[a.kind] - order[b.kind] || (a.y ?? 0) - (b.y ?? 0));
  for (const { kind, set, choices, y } of sets) {
    const sourceId = await confirmImport(await stageImport(set.mesh, 'dae'), defaultSettings('dae'), { gameMaterials: true, classify: false });
    const source = projectStore.getState().doc?.sources.find((s) => s.id === sourceId);
    if (!sourceId || !source) continue;
    setPlacement(sourceId, { ...source.placement, position: [0, 0, 0] });
    const front = set.axle === 'front' || (set.axle === 'any' && !done.has('suspension'));
    assignToNewPart(
      (useSceneStore.getState().sources[sourceId]?.meshes ?? []).map((m) => m.key),
      kind === 'suspension' ? { taxonomyId: 'suspension_set', position: front ? 'F' : 'R' } : { taxonomyId: `${kind}_set` },
    );
    const same = { setId: set.id, name: set.name, vehicle: set.vehicleName, type: set.type, sourceId, ...(Object.keys(choices).length ? { choices } : {}) };
    projectStore.getState().execute({
      label: `Fit ${set.name}`,
      apply: (d: Project) => {
        if (kind !== 'suspension') {
          d.powertrain[kind] = { ...same, tuning: {}, edits: emptyEdits() };
          return;
        }
        const track = setTrack(data[set.id]?.parts ?? {});
        const n = d.axles.length;
        d.axles.push({ id: `axle_${sourceId}`, name: front ? (n ? 'Second front axle' : 'Front axle') : n > 1 ? `Axle ${n + 1}` : 'Rear axle', y: y!, track: track ?? 1.5, steered: front, tuning: {}, ownMeshes: [], fitted: { ...same, ...(track ? { track } : {}) } });
      },
    });
    done.add(kind);
  }
  // The pickers read the folder again: these are in it now.
  await Promise.all([useSuspensionCatalogue.getState().load(true), usePowertrainCatalogue.getState().load(true)]).catch(() => undefined);
  return done;
}

/**
 * The car as the game has it, as parts, structure, hinges and triggers in an empty project. What's in
 * `inGear` is left out: that comes as complete sets. Returns the parts that open in the game and can't here.
 */
export function bringOver(d: Project, tax: Taxonomy, car: GameVehicle, inGear: ReadonlySet<string>, drawn: ReadonlyMap<string, string>, keysByMesh: ReadonlyMap<string, string[]>): string[] {
  // ---- parts: one per jbeam part that draws meshes or has nodes, named for what it is
  // Only nodes that come over count: the game numbers the nodes it makes for pressure wheels, and
  // those are made again from the wheel's settings.
  const nodes = car.nodes.filter((n) => !inGear.has(n.part ?? ''));
  const nodeCount = new Map<string, number>();
  for (const n of nodes) if (n.pos && NODE_ID.test(n.id)) nodeCount.set(n.part ?? '', (nodeCount.get(n.part ?? '') ?? 0) + 1);
  const jbeamParts = [...new Set([...drawn.values(), ...nodeCount.keys()])].filter(Boolean);
  const main = [...nodeCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? jbeamParts[0];

  const shut: string[] = [];
  const partFor = new Map<string, string>();
  const body = createPart(d, tax, { taxonomyId: 'body' });
  body.displayName = main ?? 'Body';
  partFor.set(main ?? '', body.id);
  for (const jp of jbeamParts) {
    if (partFor.has(jp)) continue;
    const guess = tax.classifier.classify(jp.replace(new RegExp(`^${car.model}_`), ''));
    const kind = guess.taxonomyId && tax.entry(guess.taxonomyId) ? guess.taxonomyId : 'trim';
    const part = createPart(d, tax, { taxonomyId: kind, position: guess.position ?? sideOf(jp, tax.entry(kind)?.positionAxis), parentPartId: body.id });
    part.displayName = jp;
    partFor.set(jp, part.id);
    // Parts with nodes keep them; the rest ride on the body, as the game draws them.
    d.proxy.parts[part.id] = { mode: 'hull', detail: 0.5, symmetry: true, maxEdge: 0, minEdge: 0, inset: 0, bracing: 'none', attachment: 'bolted', massKg: null, role: nodeCount.get(jp) ? 'own' : 'rides' };
  }
  d.proxy.parts[body.id] = { mode: 'hull', detail: 0.5, symmetry: true, maxEdge: 0, minEdge: 0, inset: 0, bracing: 'none', attachment: 'bolted', massKg: null, role: 'own' };
  // A mirror goes with its door, as the game's slots have it.
  for (const [jp, on] of fittedTo(car.paths)) {
    const part = d.parts.find((p) => p.id === partFor.get(jp));
    if (part && part.id !== body.id) part.parentPartId = partFor.get(on) ?? body.id;
  }

  for (const [mesh, keys] of keysByMesh) {
    const jp = drawn.get(mesh);
    for (const k of keys) {
      if (jp === undefined) d.ignoredMeshes.push(k);
      else d.assignments[k] = partFor.get(jp) ?? body.id;
    }
  }
  const seen = new Set<string>();
  const hips = car.nodes.filter((n) => n.pos && /^ocp[A-Z]+ref$/.test(n.id));
  d.nodes = nodes
    .filter((n) => n.pos && NODE_ID.test(n.id) && !seen.has(n.id) && seen.add(n.id))
    .map((n) => ({ id: n.id, partId: partFor.get(n.part ?? '') ?? body.id, pos: n.pos!, weight: finite(n.weight) && n.weight! > 0 ? n.weight! : 25, manual: true, asInGame: true, ...nodeOptions(n) }));
  d.beams = car.beams
    .filter(([a, b, , , , , part]) => seen.has(a) && seen.has(b) && a !== b && !inGear.has(part || ''))
    .map((b) => {
      const [id1, id2, , , , , part] = b;
      const options = beamOptions(b);
      return { id1, id2, partId: partFor.get(part || '') ?? body.id, kind: 'edge' as const, ...(Object.keys(options).length ? { options } : {}) };
    });
  d.tris = car.tris.filter(([a, b, c, part]) => !inGear.has(part || '') && seen.has(a) && seen.has(b) && seen.has(c) && a !== b && b !== c && a !== c).map(([a, b, c, part, more]) => ({ ids: [a, b, c], partId: partFor.get(part || '') ?? body.id, ...(more ? { options: own(more) } : {}) }));
  d.torsionbars = car.torsionbars.filter((t) => !inGear.has(t.part || '') && t.ids.every((id) => seen.has(id))).map((t) => {
    const [deform, strength, angle] = [finite(t.deform), finite(t.strength), finite(t.angle)];
    return { partId: partFor.get(t.part || '') ?? body.id, ids: t.ids as [string, string, string, string], spring: t.spring, damp: t.damp, ...(deform !== undefined ? { deform } : {}), ...(strength !== undefined ? { strength } : {}), ...(angle ? { precompressionAngle: angle } : {}) };
  });
  d.rails = car.rails
    .filter((r) => NODE_ID.test(r.name) && !inGear.has(r.part || '') && r.links.length > 1 && r.links.every((id) => seen.has(id)))
    .map((r) => ({
      partId: partFor.get(r.part || '') ?? body.id, name: r.name, links: r.links, looped: r.looped, capped: r.capped,
      // With no spring of its own the game takes the car's usual beam's.
      slides: r.slides.filter((s) => seen.has(s.id)).map((s) => ({ id: s.id, spring: finite(s.spring) ?? 4_300_000, tolerance: s.tolerance, fixed: s.fixed, ...(finite(s.strength) !== undefined ? { strength: finite(s.strength)! } : {}) })),
    }));
  // Who sits where: each dummy on the seat whose nodes are nearest.
  const onSeat = new Map<string, [number, number, number][]>();
  for (const h of hips) {
    const gap = (n: (typeof d.nodes)[number]) => Math.hypot(n.pos[0] - h.pos![0], n.pos[1] - h.pos![1], n.pos[2] - h.pos![2]);
    const seats = new Set(d.parts.filter((p) => p.taxonomyId === 'seat' || p.taxonomyId === 'rear_seat').map((p) => p.id));
    const near = d.nodes.filter((n) => seats.has(n.partId)).sort((a, b) => gap(a) - gap(b))[0];
    if (near) onSeat.set(near.partId, [...(onSeat.get(near.partId) ?? []), h.pos!]);
  }
  for (const [id, refs] of onSeat) {
    const seat = d.parts.find((p) => p.id === id);
    const hip = hipOf(d.nodes.filter((n) => n.partId === id), refs);
    if (seat && hip) seat.hip = hip;
  }
  // What opens, as hinges again.
  // A hood has two: the lock its release lets go, and the catch that still holds it.
  const second = (l: (typeof car.latches)[number]) => (/catch/i.test(l.name) ? 1 : 0);
  for (const latch of [...car.latches].sort((a, b) => second(a) - second(b))) {
    const part = d.parts.find((p) => p.id === partFor.get(latch.part));
    if (!part || part.id === body.id) continue;
    const has = d.hinges.find((h) => h.partId === part.id);
    if (has) {
      if (seen.has(latch.id1) && seen.has(latch.id2) && NODE_ID.test(latch.name)) (has.moreLatches ??= []).push({ name: latch.name, nodes: [latch.id1, latch.id2], strength: typeof latch.strength === 'number' ? latch.strength : has.latchStrength, push: latch.push ?? [0, 0, 0, 0] });
      continue;
    }
    const moving = new Set([part.id]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const p of d.parts) if (p.parentPartId && moving.has(p.parentPartId) && !moving.has(p.id)) grew = !!moving.add(p.id);
    }
    const found = recoverHinge(part, latch, d.nodes, d.beams, moving);
    found.kinds.forEach((kind, i) => (d.beams[i]!.kind = kind));
    if (found.hinge) d.hinges.push({ id: `h_${part.id}`, ...found.hinge });
    else {
      d.beams = d.beams.filter((_, i) => !found.drop.has(i));
      for (const w of found.weld) d.beams.push({ ...w, partId: part.id, kind: 'attach' });
      shut.push(part.displayName);
    }
  }
  // What can be clicked: its handles, levers and switches. The export gives each seat its own.
  const clicks: Trigger[] = [];
  for (const t of car.triggers) {
    const part = inGear.has(t.part || '') ? undefined : d.parts.find((p) => p.id === partFor.get(t.part || ''));
    if (!part || !ACTION.test(t.action) || !t.pos.every(Number.isFinite) || !t.size.every(Number.isFinite)) continue;
    const hinge = d.hinges.find((h) => h.partId === part.id);
    // A two-door's "door_L" is its front left here.
    const action = hinge && /^door_[LR]$/.test(t.action) ? hinge.action : t.action;
    clicks.push({ id: uniqueTriggerId(clicks, t.name), partId: part.id, pos: t.pos, size: t.size.map((x) => Math.max(0.01, Math.abs(x))) as [number, number, number], rotation: [0, 0, 0], action });
  }
  if (clicks.length) d.triggers = clicks;
  const r = car.refNodes;
  if (r?.ref && r.back && r.left && r.up && seen.has(r.ref)) d.proxy.refNodes = { ref: r.ref, back: r.back, left: r.left, up: r.up, leftCorner: r.leftCorner ?? r.left, rightCorner: r.rightCorner ?? r.ref };
  return shut;
}

export async function openCurrentCar(): Promise<void> {
  const forge = window.forge as GameForge;
  const ui = useUiStore.getState();
  if (!forge.game) return;
  const car = await forge.game.vehicle();
  if (!car) {
    ui.pushStatus('Get in a car first: this opens the car you are driving.', 'warning', 7000);
    return;
  }
  const slug = `${car.model}_edit`.toLowerCase().replace(/[^a-z0-9_]+/g, '_').slice(0, 60);
  const made = await newProject({ name: `${car.model} (edit)`, slug, brand: '', description: `${car.model}, changed with JBeam Forge.`, author: useSettingsStore.getState().settings?.author ?? '' });
  if (!made) return;
  // The game's own car: the mod has to say so, and be free. A mod's car is the player's own or
  // somebody's, and only they know which.
  const dialogs = useDialogStore.getState();
  const yes = car.official === false
    ? await dialogs.askConfirm('Editing a car from a mod', `${car.model} comes from a mod. If it’s yours, carry on. If someone else made it, ask them before you share your changes, and name them under Properties → Ported from.`, 'Open it', 'primary')
    : await dialogs.askConfirm('Editing a car from the game', `This car comes with BeamNG.drive. A mod made from it is fine as long as it credits the game and is free: never sold or put behind a paywall. The mod will say “Ported from BeamNG.drive”.`, 'The mod will be free', 'primary');
  if (!yes) return;
  if (car.official !== false) projectStore.getState().execute({ label: 'Ported from BeamNG.drive', apply: (d) => void (d.meta.portedFrom = { game: 'BeamNG.drive', credit: 'BeamNG', owned: true, free: true }) });

  // ---- its suspensions, engine and gearbox, as complete sets: those drive, plain structure doesn't
  ui.pushStatus(`Reading ${car.model}'s suspension, engine and gearbox…`, 'info', 30000);
  const { gear, model } = await forge.game.cutCar(car).catch((err: unknown): DrivenCar => {
    console.warn('running gear:', err);
    return { gear: null, model: null };
  });
  // Parts whose own structure isn't copied: the running gear comes as sets, and the export seats the dummies.
  const inGear = new Set(gear?.parts ?? []);
  for (const [part, path] of Object.entries(car.paths)) if (isOccupant(path)) inGear.add(part);

  // ---- the car's models; what the configuration doesn't draw is set aside
  ui.pushStatus(`Bringing in ${car.model}'s models…`, 'info', 20000);
  const drawn = new Map(car.flexbodies.filter((f) => !inGear.has(f.part ?? '')).map((f) => [f.mesh, meshOwner(car, f)]));
  const keysByMesh = new Map<string, string[]>();
  for (const path of model ? [model] : car.models) {
    try {
      const staged = await stageImport(path, 'dae');
      const sourceId = await confirmImport(staged, defaultSettings('dae'), { classify: false, gameMaterials: true });
      if (!sourceId) continue;
      for (const m of useSceneStore.getState().sources[sourceId]?.meshes ?? []) {
        const name = m.name.replace(/\.\d{3}$/, '');
        keysByMesh.set(name, [...(keysByMesh.get(name) ?? []), m.key]);
      }
    } catch (err) {
      ui.pushStatus(`Couldn't read ${path.split('/').pop()}: ${err instanceof Error ? err.message : String(err)}`, 'warning', 8000);
    }
  }

  let shut: string[] = [];
  projectStore.getState().execute({ label: `Bring over ${car.model}`, apply: (d: Project) => void (shut = bringOver(d, currentTaxonomy(), car, inGear, drawn, keysByMesh)) });
  const fitted = gear ? await fitDrivenGear(gear) : new Set<string>();
  const missing = (['suspension', 'engine', 'gearbox'] as const).filter((k) => !fitted.has(k));
  const doc = projectStore.getState().doc;
  ui.pushStatus(`${car.model}: ${doc?.parts.length ?? 0} parts, ${doc?.nodes.length ?? 0} nodes, ${doc?.beams.length ?? 0} beams, as the game has it.${shut.length ? ` ${shut.join(', ')} can’t open: add a hinge in Moving parts.` : ''} ${!missing.length ? 'Its own suspension, engine and gearbox are fitted: Drive it works as it is.' : `To drive it, fit ${missing.map((k) => (k === 'suspension' ? 'a suspension' : k === 'engine' ? 'an engine' : 'a gearbox')).join(' and ')} in ${missing.includes('suspension') ? 'Suspension' : 'Engine'}.`}`, shut.length || missing.length ? 'warning' : 'success', 12000);
}

type Game = {
  telemetry?: () => Promise<unknown>;
  model?: () => Promise<string | null>;
  library?: (kind: ContentKind) => Promise<GameLibraryItem[]>;
  libraryRemove?: (kind: ContentKind, paths: string[]) => Promise<void>;
  checksStatus?: () => Promise<{ stage: string; checks: Record<string, CheckResult> } | null>;
  spawn: (model: string, config?: string) => Promise<void>; measure: (model: string, config?: string) => Promise<unknown>; checks?: (wait?: number, only?: string[]) => Promise<unknown>; tune?: (set: Tune) => Promise<void>; tuned?: () => Promise<{ set: Tune; found?: TuneFound } | null>; close: () => Promise<void>; draw: (s: { nodes: [number, number, number][]; beams: [number, number][] } | null) => Promise<void> };
export const gameApi = () => game();
const game = () => (window.forge as GameForge & { game?: Game }).game as Game | undefined;

/**
 * In the game: install the mod as it is now and put it through the game's own performance tests
 * (0-100, top speed, braking, off-road) on the flat test map. The figures go in the vehicle selector
 * at once, and into the mod's files on the next export.
 */
export async function measureInGame(): Promise<void> {
  const ui = useUiStore.getState();
  const g = game();
  const doc = projectStore.getState().doc;
  if (!g || !doc) return;
  if ((doc.meta.modKind ?? 'vehicle') !== 'vehicle') {
    ui.pushStatus('Only a whole car can be measured.', 'warning', 6000);
    return;
  }
  if (!(await testInGame({ spawn: false }))) return;
  const pc = doc.configs.find((c) => c.id === doc.defaultConfigId);
  await g.measure(doc.meta.slug, `vehicles/${doc.meta.slug}/${pc ? configFileName(pc) : 'default'}.pc`);
  ui.pushStatus('Measuring on the test map: the figures show on screen when it’s done (a minute or two).', 'info', 9000);
  await g.close();
}

/**
 * In the game: install the mod as it is now, put it on the map and run the checks the game's own
 * tester doesn't make: every door and lid is unlatched and shut again, rams are moved, the car is
 * dropped on its wheels, driven round a skidpad, and run into a bollard at 50 km/h. Each says pass or fail on screen.
 */
export async function checkInGame(): Promise<void> {
  const ui = useUiStore.getState();
  const g = game();
  if (!g?.checks) return;
  if (!(await testInGame())) return;
  // The car is on its way to the map: the checks start once it has had time to arrive and settle.
  await g.checks(10);
  ui.pushStatus('Checking doors, rams, a 1 m drop, the skidpad and a 50 km/h pole: the results show on screen in about a minute.', 'info', 9000);
}

/** In the game: install the mod as it is now and drive it, in the game's own physics. */
export async function testInGame(opts: { spawn?: boolean } = {}): Promise<boolean> {
  const ui = useUiStore.getState();
  const g = game();
  const doc = projectStore.getState().doc;
  if (!g || !doc) return false;
  await loadFittedSets();
  const prepared = prepareExport();
  if (!prepared) return false;
  if (prepared.report.errors.length) {
    ui.pushStatus(`${prepared.report.errors.length} thing${prepared.report.errors.length === 1 ? '' : 's'} to fix before it can be driven: Export lists them.`, 'warning', 8000);
    void openExport();
    return false;
  }
  const bundle = await finalBundle(prepared.bundle, (text) => ui.pushStatus(text, 'info', 4000));
  const r = await call('export:install', bundle);
  if ((doc.meta.modKind ?? 'vehicle') !== 'vehicle') {
    ui.pushStatus(`Installed to ${r.path}. Spawn the car it's for and pick it in the parts menu.`, 'success', 9000);
    return true;
  }
  if (opts.spawn === false) return true;
  await g.spawn(doc.meta.slug);
  await g.close();
  return true;
}

let drawn = false;

/** In the game: draw the project's nodes and beams on the car being driven (again to stop). */
export async function toggleShowOnCar(): Promise<boolean> {
  const g = game();
  const doc = projectStore.getState().doc;
  if (!g || !doc) return false;
  drawn = !drawn;
  if (!drawn) {
    await g.draw(null);
    return false;
  }
  const index = new Map(doc.nodes.map((n, i) => [n.id, i]));
  await g.draw({ nodes: doc.nodes.map((n) => n.pos), beams: doc.beams.flatMap((b) => (index.has(b.id1) && index.has(b.id2) ? [[index.get(b.id1)!, index.get(b.id2)!] as [number, number]] : [])) });
  return true;
}

/** In the game: back to driving (F10 does the same). */
export function backToDriving(): void {
  void game()?.close();
}
