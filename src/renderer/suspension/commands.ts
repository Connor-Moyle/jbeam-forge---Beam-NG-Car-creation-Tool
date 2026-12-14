import { allFitted } from '@shared/project/fittings';
import { startPlacing } from '@renderer/scene/placeFitted';
import type { SetChoices } from '@shared/suspension/options';
import { emptyEdits } from '@shared/project/schema';
import { Box3 } from 'three';
import { create } from 'zustand';
import type { SuspensionSet } from '@shared/ipc-contract';
import type { SuspensionSetData } from '@shared/export/jbeam';
import type { Axle } from '@shared/project/schema';
import { removeSourceFromDoc } from '@shared/project/removeSource';
import { projectStore } from '@renderer/app/stores/project';
import { useSceneStore } from '@renderer/app/stores/scene';
import { useUiStore } from '@renderer/app/stores/ui';
import { call } from '@renderer/diagnostics/ipc';
import { confirmImport } from '@renderer/import/importFlow';
import { setPlacement } from '@renderer/import/PlacementDialog';
import { defaultSettings, stageImport } from '@renderer/import/pipeline';
import { cornerTargets } from '@renderer/objects/placeObject';
import { assignToNewPart } from '@renderer/parts/commands';
import { IDENTITY_EDIT, IDENTITY_MATRIX, isIdentityTransform, mirroredName, multiply, type M } from '@shared/mesh/meshEdit';
import { correctOldTracks } from '@shared/suspension/track';
import { ownWheelFittings, setTrack, setWheels, wheelLine } from '@shared/suspension/wheels';
import { bakeSlotOffsets } from '@shared/suspension/slotPlaces';
import { axleTags, SET_KINDS } from '@shared/export/jbeam';
import type { JbeamObject } from '@shared/jbeam/parse';
import type { Project } from '@shared/project/schema';
import { nodesFoulingTyres, outOfTyre, type StockTyre } from '@shared/suspension/arch';
import type { SetWheel } from '@shared/suspension/wheels';
import { SPRING_SCALE, springScaleFor } from '@shared/suspension/load';
import { resolveConfig } from '@shared/export/configs';
import { configStats } from '@shared/export/configStats';
import { currentTaxonomy } from '@renderer/parts/taxonomy';

/**
 * Suspension workshop (Phase 10): the car's axles, and complete suspensions
 * from the stock vehicles fitted to them.
 */

/** Per fitted axle: the car's own nodes that start inside its tyres (none: nothing to say). */
export function tyreFouls(doc: Project): { axle: Axle; set: SuspensionSet; tyre: StockTyre; wheels: SetWheel[]; inside: { id: string; pos: Project['nodes'][number]['pos']; part: string }[] }[] {
  const catalogue = useSuspensionCatalogue.getState().sets ?? [];
  const partNames = new Map(doc.parts.map((p) => [p.id, p.displayName]));
  const setPart = new Set(doc.parts.filter((p) => SET_KINDS.has(p.taxonomyId)).map((p) => p.id));
  const ownNodes = doc.nodes.filter((n) => partNames.has(n.partId) && !setPart.has(n.partId)).map((n) => ({ id: n.id, pos: n.pos, part: partNames.get(n.partId)! }));
  const out = [];
  for (const axle of (doc.axles ?? []).filter((a) => a.fitted)) {
    const set = catalogue.find((s) => s.id === axle.fitted!.setId);
    const parts = useSetData.getState().data[axle.fitted!.setId]?.parts;
    if (!set?.tyre || !parts) continue;
    const offset = doc.sources.find((s) => s.id === axle.fitted!.sourceId)?.placement.position ?? [0, 0, 0];
    const wheels = setWheels(parts, offset);
    out.push({ axle, set, tyre: set.tyre, wheels, inside: nodesFoulingTyres(wheels, set.tyre, ownNodes) });
  }
  return out;
}

/** What the car weighs in its default configuration, kg (null until it has parts with weights). */
export function carWeightKg(doc: Project): number | null {
  const tax = currentTaxonomy();
  const sets = useSetData.getState().data;
  const config = doc.configs.find((c) => c.id === doc.defaultConfigId) ?? null;
  return configStats(doc, tax, resolveConfig(doc, tax, config, sets), sets).weightKg;
}

/** The spring scale that would match an axle's suspension to this car, or null when it suits already (or the weights aren't known). */
export function springScaleWanted(doc: Project, axle: Axle): number | null {
  const set = axle.fitted && (useSuspensionCatalogue.getState().sets ?? []).find((s) => s.id === axle.fitted!.setId);
  return set ? springScaleFor(carWeightKg(doc), set.vehicleWeight) : null;
}

/** Scale an axle's suspension springs and dampers (null: back to the game's numbers). */
export function setSpringScale(axleId: string, k: number | null): void {
  projectStore.getState().execute({
    label: k === null ? 'Springs as the game made them' : `Springs ×${k} for this car's weight`,
    apply: (d) => {
      const a = d.axles.find((x) => x.id === axleId);
      if (!a) return;
      a.edits ??= emptyEdits();
      if (k === null) delete a.edits.fields[SPRING_SCALE];
      else a.edits.fields[SPRING_SCALE] = k;
    },
  });
}

/** Move every node that starts inside a fitted suspension's tyres out to just past the tread (undoable). Returns how many moved. */
export function moveNodesOutOfTyres(): number {
  const doc = projectStore.getState().doc;
  if (!doc) return 0;
  const moves = new Map<string, [number, number, number]>();
  for (const f of tyreFouls(doc)) {
    for (const n of f.inside) {
      // The wheel it is in (the nearest axis).
      const w = f.wheels.reduce((best, x) => (Math.hypot(x.centre[0] - n.pos[0], x.centre[1] - n.pos[1], x.centre[2] - n.pos[2]) < Math.hypot(best.centre[0] - n.pos[0], best.centre[1] - n.pos[1], best.centre[2] - n.pos[2]) ? x : best));
      moves.set(n.id, outOfTyre(moves.get(n.id) ?? n.pos, w, f.tyre));
    }
  }
  if (!moves.size) return 0;
  projectStore.getState().execute({
    label: `Move ${moves.size} node${moves.size === 1 ? '' : 's'} out of the tyres`,
    apply: (d) => {
      for (const n of d.nodes) {
        const to = moves.get(n.id);
        if (to) Object.assign(n, { pos: to, manual: true });
      }
    },
  });
  return moves.size;
}

/** The catalogue of complete suspensions (from the BeamNG install; reloaded after a library scan). */
export const useSuspensionCatalogue = create<{ sets: SuspensionSet[] | null; load: (force?: boolean) => Promise<void> }>()((set, get) => ({
  sets: null,
  load: async (force = false) => {
    if (get().sets && !force) return;
    set({ sets: await call('suspension:catalogue') });
  },
}));

/** Sets' jbeam and attachment points, loaded on demand (the exporter and the tuning page read them). */
export const useSetData = create<{ data: Record<string, SuspensionSetData>; /** By fitting (sourceId): the game's wheel parts an axle beyond the first of its end carries as its own copies. */ wheelParts: Record<string, Record<string, JbeamObject>>; ensure: (ids: readonly string[]) => Promise<void> }>()((set, get) => ({
  data: {},
  wheelParts: {},
  ensure: async (ids) => {
    const missing = ids.filter((id) => !get().data[id]);
    for (const id of missing) {
      const d = await call('suspension:set', { id });
      // Nodes of parts in slots with an offset (the MD-Series' wheels) moved to where the game puts them.
      // As they came as well: the parts the exporter swaps in have yet to be moved, by the slots of the ones chosen.
      if (d) set((s) => ({ data: { ...s.data, [id]: { ...d, parts: bakeSlotOffsets(d.parts), raw: d.parts } } }));
    }
  },
}));

/** Load the jbeam of every suspension, engine and gearbox fitted in the project. */
export function fittedSetIds(doc: Project | null): string[] {
  return [
    ...allFitted(doc).map((f) => f.setId),
    // A body panel mod's stock part.
    ...(doc?.panel ? [doc.panel.setId] : []),
  ];
}

export async function loadFittedSets(): Promise<void> {
  const doc = projectStore.getState().doc;
  const ids = fittedSetIds(doc);
  if (ids.length) await useSetData.getState().ensure(ids);
  // A project from before 0.21: its suspensions' widths were measured too narrow.
  const real = (id: string) => setTrack(useSetData.getState().data[id]?.parts ?? {});
  if (doc && correctOldTracks(structuredClone(doc.axles ?? []), real)) {
    projectStore.getState().execute({ label: 'Correct suspension widths', apply: (d) => void correctOldTracks(d.axles, real) });
    useUiStore.getState().pushStatus('The fitted suspensions’ widths were measured 63 cm too narrow before 0.21 and are now corrected: check the Track of each axle before you export.', 'warning', 12000);
  }
  // Axles beyond the first of their end: the game's wheels they carry as their own copies.
  const own = ownWheelFittings(doc?.axles ?? [], (id) => useSetData.getState().data[id]?.parts);
  const wheelParts: Record<string, Record<string, JbeamObject>> = {};
  for (const [sourceId, names] of own) wheelParts[sourceId] = names.length ? await call('beamng:wheelParts', { names }).catch(() => ({})) : {};
  useSetData.setState({ wheelParts });
  // The catalogue too: the export's checks read each set's car, its weight and its tyres from it,
  // and it was only loaded once the Suspension tab had been opened.
  if (ids.length) await useSuspensionCatalogue.getState().load().catch(() => undefined);
}

/** Which axle the picker is choosing for. */
export const useSuspensionUi = create<{ axleId: string | null; optionAxleId: string | null; tuneId: string | null; driveId: string | null; wheelId: string | null; pick: (id: string | null) => void; pickOption: (id: string | null) => void; tune: (id: string | null) => void; drive: (id: string | null) => void; wheels: (id: string | null) => void }>()((set) => ({
  axleId: null,
  optionAxleId: null,
  tuneId: null,
  driveId: null,
  wheelId: null,
  pick: (axleId) => set({ axleId, optionAxleId: null, tuneId: null, driveId: null, wheelId: null }),
  pickOption: (optionAxleId) => set({ optionAxleId, axleId: null, tuneId: null, driveId: null, wheelId: null }),
  tune: (tuneId) => set({ tuneId, axleId: null, optionAxleId: null, driveId: null, wheelId: null }),
  drive: (driveId) => set({ driveId, axleId: null, optionAxleId: null, tuneId: null, wheelId: null }),
  wheels: (wheelId) => set({ wheelId, axleId: null, optionAxleId: null, tuneId: null, driveId: null }),
}));

/** Which sets suit an axle: front (steered) sets for one that steers, rear for the others; "any" fits both. */
export function axleKind(_axles: readonly Axle[], axle: Axle): 'front' | 'rear' {
  return axle.steered ? 'front' : 'rear';
}

const newId = () => `axle_${crypto.randomUUID().slice(0, 8)}`;

/** Front and rear axles where the car's wheels are (or would be, for a body that size). */
export function setUpAxles(): void {
  const t = cornerTargets('');
  if (!t) {
    useUiStore.getState().pushStatus('Import the car first: axles are placed from its wheels or its size.', 'warning');
    return;
  }
  const track = (fl: number[], fr: number[]) => Math.max(0.5, Math.abs(fl[0]! - fr[0]!));
  const axles: Axle[] = [
    { id: newId(), name: 'Front axle', y: (t.at.FL[1] + t.at.FR[1]) / 2, track: track(t.at.FL, t.at.FR), steered: true, tuning: {}, ownMeshes: [], fitted: null },
    { id: newId(), name: 'Rear axle', y: (t.at.RL[1] + t.at.RR[1]) / 2, track: track(t.at.RL, t.at.RR), steered: false, tuning: {}, ownMeshes: [], fitted: null },
  ];
  projectStore.getState().execute({ label: 'Set up axles', apply: (d) => void (d.axles = axles) });
  useSuspensionUi.getState().pick(axles[0]!.id);
}

/** Another axle behind the last one (trucks, six-wheelers). */
export function addAxle(): void {
  const doc = projectStore.getState().doc;
  const last = doc?.axles.at(-1);
  if (!doc || !last) return setUpAxles();
  const axle: Axle = { id: newId(), name: `Axle ${doc.axles.length + 1}`, y: last.y + 1.3, track: last.track, steered: false, tuning: {}, ownMeshes: [], fitted: null };
  projectStore.getState().execute({ label: 'Add axle', apply: (d) => void d.axles.push(axle) });
}

export function updateAxle(id: string, patch: Partial<Omit<Axle, 'id' | 'fitted'>>): void {
  projectStore.getState().execute({
    label: 'Change axle',
    coalesce: `axle:${id}:${Object.keys(patch).join(',')}`,
    apply: (d) => {
      const a = d.axles.find((x) => x.id === id);
      if (!a) return;
      // Its suspensions ride along the car with the axle.
      if (patch.y !== undefined && patch.y !== a.y)
        for (const s of d.sources) {
          if (![a.fitted, ...(a.alternates ?? [])].some((f) => f?.sourceId === s.id)) continue;
          const [x, y, z] = s.placement.position;
          s.placement = { ...s.placement, position: [x, Math.round((y + patch.y - a.y) * 1e6) / 1e6, z] };
        }
      Object.assign(a, patch);
    },
  });
  if (patch.y !== undefined) followSetWheels(id);
}

/** The keys of a fitted set's meshes the user moved, turned or resized on their own. */
export function movedSetMeshes(doc: Project, sourceId: string): string[] {
  const prefix = `${sourceId}:`;
  return Object.keys(doc.meshEdits).filter((k) => k.startsWith(prefix) && !isIdentityTransform(doc.meshEdits[k]!));
}

/** Every one of a set's meshes back where the game (and the axle's track) put it. */
export function resetSetMoves(sourceId: string): void {
  const doc = projectStore.getState().doc;
  const keys = doc ? movedSetMeshes(doc, sourceId) : [];
  if (!keys.length) return;
  projectStore.getState().execute({
    label: 'Reset suspension moves',
    apply: (d) => {
      for (const k of keys) delete d.meshEdits[k];
    },
  });
}

/**
 * Copy the moves of a set's meshes on one side onto their opposite numbers ("…_FL" ↔ "…_FR"),
 * mirrored across the car. Mirrors the selected ones when any of the set is selected, else every
 * moved mesh whose opposite number hasn't been moved. Returns how many were mirrored.
 */
export function mirrorSetMoves(sourceId: string, selection: readonly string[]): number {
  const doc = projectStore.getState().doc;
  if (!doc) return 0;
  const names = new Set((useSceneStore.getState().sources[sourceId]?.meshes ?? []).map((m) => m.name));
  const moved = movedSetMeshes(doc, sourceId);
  const picked = selection.filter((k) => moved.includes(k));
  const pairs: [string, string][] = [];
  for (const k of picked.length ? picked : moved) {
    const name = k.slice(sourceId.length + 1);
    const other = mirroredName(name);
    const otherKey = `${sourceId}:${other}`;
    if (!names.has(other) || other === name || pairs.some(([, to]) => to === k)) continue;
    if (!picked.length && moved.includes(otherKey)) continue;
    pairs.push([k, otherKey]);
  }
  if (!pairs.length) return 0;
  projectStore.getState().execute({
    label: 'Mirror suspension moves',
    apply: (d) => {
      for (const [from, to] of pairs) {
        const e = d.meshEdits[from]!;
        // Across the car's middle: sideways goes the other way, so do the turns about the other two axes.
        d.meshEdits[to] = { ...(d.meshEdits[to] ?? structuredClone(IDENTITY_EDIT)), position: [-e.position[0], e.position[1], e.position[2]], rotation: [e.rotation[0], -e.rotation[1], -e.rotation[2]], scale: [...e.scale] };
      }
    },
  });
  return pairs.length;
}

/** Remove an axle and the suspension fitted to it. */
export function removeAxle(id: string): void {
  projectStore.getState().execute({
    label: 'Remove axle',
    apply: (d) => {
      const a = d.axles.find((x) => x.id === id);
      if (a?.fitted) removeSourceFromDoc(d, a.fitted.sourceId);
      d.axles = d.axles.filter((x) => x.id !== id);
    },
  });
}

export function removeSuspension(axleId: string): void {
  projectStore.getState().execute({
    label: 'Remove suspension',
    apply: (d) => {
      const a = d.axles.find((x) => x.id === axleId);
      if (a?.fitted) removeSourceFromDoc(d, a.fitted.sourceId);
    },
  });
}

function boxOfSource(sourceId: string, only?: RegExp): Box3 {
  const box = new Box3();
  for (const m of useSceneStore.getState().sources[sourceId]?.meshes ?? []) {
    if (only && !only.test(m.name)) continue;
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    if (m.geometry.boundingBox) box.union(m.geometry.boundingBox);
  }
  return box;
}

/** Fitting a suspension imports, places, assigns and records it: one undo step. */
export function fitSuspension(axleId: string, set: SuspensionSet): Promise<void> {
  return projectStore.getState().group(`Fit ${set.vehicleName} ${set.name}`, () => fitSuspensionSteps(axleId, set, false));
}

/** Another suspension for an axle, offered in its slot: each configuration picks one; the fitted one stays the default. */
export function addSuspensionOption(axleId: string, set: SuspensionSet): Promise<void> {
  return projectStore.getState().group(`Add suspension option ${set.vehicleName} ${set.name}`, () => fitSuspensionSteps(axleId, set, true));
}

export function removeSuspensionOption(axleId: string, sourceId: string): void {
  projectStore.getState().execute({
    label: 'Remove suspension option',
    apply: (d) => {
      const a = d.axles.find((x) => x.id === axleId);
      if (a?.alternates?.some((s) => s.sourceId === sourceId)) removeSourceFromDoc(d, sourceId);
    },
  });
}

/**
 * Fit a complete suspension to an axle: it comes in as its own model (the
 * game's materials, its parts classified), centred on the car, its hubs on
 * the axle line at wheel-centre height. Replaces what was on the axle, or
 * (`asOption`) joins it as another suspension the axle's slot offers.
 */
async function fitSuspensionSteps(axleId: string, set: SuspensionSet, asOption: boolean): Promise<void> {
  const doc = projectStore.getState().doc;
  const axle = doc?.axles.find((a) => a.id === axleId);
  if (!doc || !axle) return;
  // This end's wheels say where the middle of the car and the wheel centres' height are (the body's
  // box doesn't: a suspension fitted before, with a steering box to one side, is in it).
  const targets = cornerTargets('');
  const corners = targets?.at;
  const [left, right] = axleKind(doc.axles, axle) === 'front' ? [corners?.FL, corners?.FR] : [corners?.RL, corners?.RR];
  // Without wheels on the car (one opened from the game has none of its own) the suspension it stands on knows better
  // than a guess from its size: the 200BX's extra ones each went in lower than the last, down to 82 cm too low.
  if (axle.fitted) await useSetData.getState().ensure([axle.fitted.setId]);
  const holds = axle.fitted && targets?.from !== 'parts' ? wheelLine(useSetData.getState().data[axle.fitted.setId]?.parts ?? {}, doc.sources.find((s) => s.id === axle.fitted!.sourceId)?.placement.position) : null;
  const carX = holds ? holds[0] : left && right ? (left[0] + right[0]) / 2 : 0;
  const wheelZ = holds ? holds[2] : left && right ? (left[2] + right[2]) / 2 : 0.3;
  const old = axle.fitted?.sourceId;
  const staged = await stageImport(set.mesh, 'dae');
  const sourceId = await confirmImport(staged, defaultSettings('dae'), { gameMaterials: true, classify: false });
  if (!sourceId) return;
  await useSetData.getState().ensure([set.id]);
  const all = boxOfSource(sourceId);
  // The set's wheel centres, from its jbeam (where the game builds the wheels), go onto the axle
  // line: the same for every set, whatever its meshes are called and however far its springs,
  // arms or driveshaft reach. Only a set with no wheels of its own is placed by its meshes.
  const native = setTrack(useSetData.getState().data[set.id]?.parts ?? {});
  let at: number[] | null = wheelLine(useSetData.getState().data[set.id]?.parts ?? {});
  if (!at) {
    let hubs = boxOfSource(sourceId, /hub|knuckle|upright/i);
    if (hubs.isEmpty()) hubs = all;
    at = [(all.min.x + all.max.x) / 2, (hubs.min.y + hubs.max.y) / 2, (hubs.min.z + hubs.max.z) / 2];
  }
  const src = projectStore.getState().doc?.sources.find((s) => s.id === sourceId);
  if (src) {
    const p = src.placement;
    // Another one of the fitted one's own car stands where that does.
    const beside = asOption && axle.fitted?.setId.split('/')[0] === set.id.split('/')[0] ? doc.sources.find((s) => s.id === axle.fitted!.sourceId)?.placement.position : undefined;
    setPlacement(sourceId, { ...p, position: beside ? [...beside] : [p.position[0] + carX - at[0]!, p.position[1] + axle.y - at[1]!, p.position[2] + wheelZ - at[2]!] });
  }
  // The whole set is one part: on export its meshes go with the game's own jbeam for them.
  const keys = (useSceneStore.getState().sources[sourceId]?.meshes ?? []).map((m) => m.key);
  const axles = projectStore.getState().doc?.axles ?? [];
  assignToNewPart(keys, { taxonomyId: 'suspension_set', position: axleKind(axles, axle) === 'front' ? 'F' : 'R' });
  if (asOption && axle.fitted) {
    projectStore.getState().execute({
      label: `Add suspension option ${set.vehicleName} ${set.name}`,
      apply: (d) => {
        const a = d.axles.find((x) => x.id === axleId);
        if (!a?.fitted) return;
        a.alternates = [...(a.alternates ?? []), { setId: set.id, name: set.name, vehicle: set.vehicleName, type: set.type, sourceId, ...(native ? { track: native } : {}) }];
        for (const [src, tag] of axleTags(a, d.axles.indexOf(a))) for (const s of a.alternates) if (s.sourceId === src && !s.tag) s.tag = tag;
      },
    });
    // Both suspensions sit on the same axle: show the fitted one.
    useSceneStore.getState().setHidden(keys, true);
    useUiStore.getState().pushStatus(`Added the ${set.vehicleName} ${set.name} as another suspension for the ${axle.name.toLowerCase()}. Each configuration picks one; it's hidden here while the fitted one shows.`, 'success', 9000);
    return;
  }
  projectStore.getState().execute({
    label: `Fit ${set.vehicleName} ${set.name}`,
    apply: (d) => {
      if (old) removeSourceFromDoc(d, old);
      const a = d.axles.find((x) => x.id === axleId);
      if (a) {
        a.fitted = { setId: set.id, name: set.name, vehicle: set.vehicleName, type: set.type, sourceId, ...(native ? { track: native } : {}) };
        // The set's own width is the axle's track until the user changes it.
        if (native) a.track = native;
        a.tuning = {};
      }
    },
  });
  const moved = followSetWheels(axleId);
  startPlacing(sourceId, 'suspension');
  const width = native ?? all.max.x - all.min.x;
  useUiStore
    .getState()
    .pushStatus(
      `Fitted the ${set.vehicleName} ${set.name} (${set.type}) to the ${axle.name.toLowerCase()}. Its track is ${(width * 1000).toFixed(0)} mm: change Track on the axle and its hubs move out and its arms lengthen to suit.${moved ? ` Your ${moved === 1 ? 'wheel and its brakes' : 'wheels and brakes'} moved onto its hubs.` : ''} The arrows are on it: drag to fine-tune (its physics and the wheels move with it), or select any one arm or hub and move it on its own.`,
      'success',
      10000,
    );
}

/**
 * What the user did to each mesh of a fitted set, as the matrix the export moves the set's nodes
 * by: its track move (hubs out, arms longer) with the user's own move, turn or resize on top.
 */
export function fittedMeshTransforms(): Map<string, M> {
  const doc = projectStore.getState().doc;
  const out = new Map<string, M>();
  if (!doc) return out;
  const ids = new Set(allFitted(doc).map((f) => f.sourceId));
  for (const id of ids) {
    for (const m of useSceneStore.getState().sources[id]?.meshes ?? []) {
      const { trackMatrix, editMatrix } = m.geometry.userData as { trackMatrix?: M; editMatrix?: M | null };
      if (trackMatrix || editMatrix) out.set(m.key, multiply(editMatrix ?? IDENTITY_MATRIX, trackMatrix ?? IDENTITY_MATRIX));
    }
  }
  return out;
}

/** The car's own parts at a wheel: they move with the wheel when a suspension holds it. */
const CORNER_KINDS = ['wheel', 'tire', 'hub', 'brake_disc', 'brake_drum', 'brake_caliper'];

function boxOfKeys(keys: ReadonlySet<string>): Box3 {
  const box = new Box3();
  for (const src of Object.values(useSceneStore.getState().sources)) {
    for (const m of src.meshes) {
      if (!keys.has(m.key)) continue;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      if (m.geometry.boundingBox) box.union(m.geometry.boundingBox);
    }
  }
  return box;
}

/**
 * Put the car's own wheels, tyres and brakes on the fitted suspension's hubs: each corner's meshes move
 * together so the wheel's centre lands on the middle of the hub axle the game builds that wheel on.
 * Returns how many corners moved.
 */
export function followSetWheels(axleId: string): number {
  const doc = projectStore.getState().doc;
  const axle = doc?.axles.find((a) => a.id === axleId);
  const fitted = axle?.fitted;
  const data = fitted && useSetData.getState().data[fitted.setId];
  if (!doc || !axle || !fitted || !data) return 0;
  const offset = doc.sources.find((x) => x.id === fitted.sourceId)?.placement.position ?? [0, 0, 0];
  const axleTag = axleKind(doc.axles, axle) === 'front' ? 'F' : 'R';
  const setPrefix = `${fitted.sourceId}:`;
  const moves: { keys: string[]; d: [number, number, number] }[] = [];
  for (const wheel of setWheels(data.parts, offset)) {
    const corner = `${axleTag}${wheel.side}`;
    const partKind = new Map(doc.parts.filter((p) => p.position === corner && CORNER_KINDS.includes(p.taxonomyId)).map((p) => [p.id, p.taxonomyId]));
    const keysOf = (kinds: readonly string[]) => Object.keys(doc.assignments).filter((k) => !k.startsWith(setPrefix) && !doc.ignoredMeshes.includes(k) && kinds.includes(partKind.get(doc.assignments[k]!) ?? ''));
    // The wheel (rim and tyre) says where the corner is; without one, the disc, drum or hub does.
    let ref = keysOf(['wheel', 'tire']);
    if (!ref.length) ref = keysOf(['brake_disc', 'brake_drum', 'hub']);
    if (!ref.length) continue;
    const box = boxOfKeys(new Set(ref));
    if (box.isEmpty()) continue;
    const c = box.getCenter(box.min.clone());
    // Onto the hub's axis (where along the car, and how high). Sideways too when the set says where
    // its wheel sits; a wheel part of the game's decides that otherwise, and the mesh keeps its place
    // along the axle, where it spins just as true.
    const d: [number, number, number] = [wheel.exact ? wheel.centre[0] - c.x : 0, wheel.centre[1] - c.y, wheel.centre[2] - c.z];
    if (Math.hypot(...d) < 0.003) continue;
    moves.push({ keys: keysOf(CORNER_KINDS), d });
  }
  if (!moves.length) return 0;
  const round = (v: number) => Math.round(v * 1e5) / 1e5;
  projectStore.getState().execute({
    label: 'Wheels onto the suspension',
    apply: (dd) => {
      for (const { keys, d } of moves)
        for (const k of keys) {
          const cur = dd.meshEdits[k] ?? structuredClone(IDENTITY_EDIT);
          dd.meshEdits[k] = { ...cur, position: [round(cur.position[0] + d[0]), round(cur.position[1] + d[1]), round(cur.position[2] + d[2])] };
        }
    },
  });
  return moves.length;
}

/** A tuning value for the fitted suspension (null = back to the game's default). */
export function setTuning(axleId: string, name: string, value: number | null): void {
  projectStore.getState().execute({
    label: 'Tune suspension',
    coalesce: `tune:${axleId}:${name}`,
    apply: (d) => {
      const a = d.axles.find((x) => x.id === axleId);
      if (!a) return;
      if (value === null) delete a.tuning[name];
      else a.tuning[name] = value;
    },
  });
}

/** A differential setting on an axle (driveline builder); null goes back to the game's. */
export function setDrivelineValue(axleId: string, key: string, value: number | string | null): void {
  projectStore.getState().execute({
    label: 'Change differential',
    coalesce: `drive:${axleId}:${key}`,
    apply: (d) => {
      const a = d.axles.find((x) => x.id === axleId);
      if (!a) return;
      const e = (a.edits ??= emptyEdits());
      const texts = (e.texts ??= {});
      delete e.fields[key];
      delete texts[key];
      if (typeof value === 'number') e.fields[key] = value;
      else if (typeof value === 'string') texts[key] = value;
    },
  });
}

export function resetDriveline(axleId: string): void {
  projectStore.getState().execute({
    label: 'Reset differentials',
    apply: (d) => {
      const a = d.axles.find((x) => x.id === axleId);
      if (a) delete a.edits;
    },
  });
}

/** The game's other parts for an axle's suspension: fitted defaults and in-game choices (`sourceId`: one of the axle's other suspensions instead). */
export function setSuspensionChoices(axleId: string, choices: SetChoices, sourceId?: string): void {
  projectStore.getState().execute({
    label: 'Choose suspension parts',
    apply: (d) => {
      const a = d.axles.find((x) => x.id === axleId);
      const s = sourceId ? a?.alternates?.find((x) => x.sourceId === sourceId) : a?.fitted;
      if (s) s.choices = choices;
    },
  });
}

/**
 * Show the user's own meshes for an axle's suspension: the game's set keeps
 * doing the physics (its jbeam), its meshes are hidden and left out of the
 * export, and the user's meshes ride on its nodes instead.
 */
export function showOwnMeshes(axleId: string, keys: readonly string[]): void {
  const doc = projectStore.getState().doc;
  const axle = doc?.axles.find((a) => a.id === axleId);
  if (!doc || !axle?.fitted) return;
  const setSource = axle.fitted.sourceId;
  const own = keys.filter((k) => !k.startsWith(`${setSource}:`));
  if (!own.length) {
    useUiStore.getState().pushStatus('Select your suspension meshes first (arms, hubs, springs…), then choose Use my meshes.', 'warning');
    return;
  }
  const setKeys = (useSceneStore.getState().sources[setSource]?.meshes ?? []).map((m) => m.key);
  const partId = doc.assignments[setKeys[0] ?? ''];
  projectStore.getState().execute({
    label: 'Use my own suspension meshes',
    apply: (d) => {
      const a = d.axles.find((x) => x.id === axleId);
      if (!a) return;
      a.ownMeshes = own;
      d.ignoredMeshes = [...new Set([...d.ignoredMeshes, ...setKeys])];
      if (partId) for (const k of own) d.assignments[k] = partId;
    },
  });
  useSceneStore.getState().setHidden(setKeys, true);
  useUiStore.getState().pushStatus(`${own.length} of your meshes now ride on the ${axle.fitted.vehicle} suspension; its own meshes are hidden and won't be exported.`, 'success', 8000);
}

/** Back to the game's meshes for an axle's suspension. */
export function showGameMeshes(axleId: string): void {
  const doc = projectStore.getState().doc;
  const axle = doc?.axles.find((a) => a.id === axleId);
  if (!doc || !axle?.fitted) return;
  const setKeys = new Set((useSceneStore.getState().sources[axle.fitted.sourceId]?.meshes ?? []).map((m) => m.key));
  const own = axle.ownMeshes;
  projectStore.getState().execute({
    label: 'Use the game’s suspension meshes',
    apply: (d) => {
      const a = d.axles.find((x) => x.id === axleId);
      if (!a) return;
      a.ownMeshes = [];
      d.ignoredMeshes = d.ignoredMeshes.filter((k) => !setKeys.has(k));
      for (const k of own) delete d.assignments[k];
    },
  });
  useSceneStore.getState().setHidden([...setKeys], false);
}
