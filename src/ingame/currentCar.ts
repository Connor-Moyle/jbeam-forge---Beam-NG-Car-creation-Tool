import { openingOf } from '@shared/hinges/schema';
import type { OptionValue } from '@shared/project/schema';
import { paintsFromGame } from '@shared/ingame/paints';
import { ATTACH, lowCorner } from '@shared/export/occupants';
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
import { fittedTo, latchSaid, recoverHinge } from '@shared/ingame/latches';
import { tunedSections, tuningOf, withoutLatches } from '@shared/ingame/carried';
import type { Project, SetHome } from '@shared/project/schema';
import type { System } from '@shared/systems/schema';
import { call } from '@renderer/diagnostics/ipc';
import { finalBundle, openExport, prepareExport } from '@renderer/export/exportFlow';
import { configFileName } from '@shared/export/configs';
import { loadFittedSets, useSetData, useSuspensionCatalogue } from '@renderer/suspension/commands';
import { usePowertrainCatalogue } from '@renderer/powertrain/commands';
import { assignToNewPart } from '@renderer/parts/commands';
import { setPlacement } from '@renderer/import/PlacementDialog';
import { emptyEdits, NODE_ID } from '@shared/project/schema';
import { setTrack, setWheels } from '@shared/suspension/wheels';
import { linkedAction, TRIGGER_ACTION, uniqueTriggerId, type Trigger } from '@shared/triggers/schema';
import { isOccupant, type DrivenCar, type DrivenGear, type GameCar } from './ownSets';
import { movedMeshes } from '@shared/systems/meshes';
import { renameInSections, rowsOf, textOf } from '@shared/systems/sections';
import type { CheckResult } from '@shared/ingame/checks';
import type { ContentKind } from '@shared/content/manifest';
import { carIsCurrent, useLiveCar } from './liveCar';
import { linkedGame, useLiveLink } from './liveLink';
import { startSteps, step, stepsSoFar } from './steps';
import type { GameBeam, GameLibraryItem, GameVehicle, Maybe, WorldLook } from './platform';

/**
 * In the game: open the car being driven as a project. The game has already built it from its
 * configuration, so the structure comes as the game has it (every node and beam with its values,
 * the refNodes); the models are the car's own, and each mesh goes to the part that draws it.
 */

/** An input action's name, as a trigger can run it. */
const ACTION = TRIGGER_ACTION;
/** By the name the Triggers workspace shows: the export puts the "common:" back. */
const plainAction = (a: string) => (linkedAction(a.replace(/^common:/, '')) === a ? a.replace(/^common:/, '') : a);

type GameForge = typeof window.forge & { ingame?: boolean; game?: { vehicle: () => Promise<GameVehicle | null>; cutCar: (car: GameVehicle) => Promise<DrivenCar> } };

/** A force; the game's 'FLT_MAX' is one that never breaks. */
const force = (v: unknown) => (v === 'FLT_MAX' ? v : finite(v));
const finite = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e30 ? v : undefined);

/**
 * The part a mesh goes to: the one owning most of the nodes it's bound to in the game. A mesh is
 * often drawn by one part and held by another's nodes (a door's skin on the door panel's nodes),
 * and here a part's meshes ride on its own nodes. Never one of `inGear`: the suspension's own part isn't
 * copied (a set stands in for it), and the SBR's subframes, held by its arms' mounts, went with it.
 */
export function meshOwner(car: GameVehicle, flexbody: GameVehicle['flexbodies'][number], inGear: ReadonlySet<string> = new Set()): string {
  const bound = new Set(flexbody.nodes ?? []);
  if (!bound.size) return flexbody.part ?? '';
  const count = new Map<string, number>();
  for (const n of car.nodes) if (n.part && !inGear.has(n.part) && n.pos && NODE_ID.test(n.id) && bound.has(n.id)) count.set(n.part, (count.get(n.part) ?? 0) + 1);
  const own = count.get(flexbody.part ?? '') ?? 0;
  const [best, most] = [...count.entries()].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
  // Its own part keeps it unless another holds more of those nodes.
  return !best || most <= own ? (flexbody.part ?? '') : best;
}

/** Which end a licence plate is on, if this is one that sits as the game's do: level, facing along the car. */
export function plateEnd(f: GameVehicle['flexbodies'][number]): 'front' | 'rear' | null {
  if (!/^licenseplate[\w-]*$/.test(f.of || f.mesh) || !f.pos || f.scale) return null;
  const [, y, z] = f.rot || [0, 0, 0];
  const turn = ((z % 360) + 360) % 360;
  return Math.abs(y) > 0.5 ? null : turn < 0.5 || turn > 359.5 ? 'front' : Math.abs(turn - 180) < 0.5 ? 'rear' : null;
}

/** Its licence plates, as plates of our own: they take the player's number and design. */
export function platesOf(car: Pick<GameVehicle, 'flexbodies'>, partOf: (f: GameVehicle['flexbodies'][number]) => string | null): Project['features']['plates'] {
  const out: Project['features']['plates'] = { front: null, rear: null };
  for (const f of car.flexbodies) {
    const end = plateEnd(f);
    const partId = end && !out[end] ? partOf(f) : null;
    if (!end || !partId || !f.pos) continue;
    const mesh = f.of || f.mesh;
    out[end] = { partId, pos: f.pos, tilt: f.rot ? f.rot[0] : 0, ...(mesh === 'licenseplate' ? {} : { mesh }) };
  }
  return out;
}

/** A two-door's "covet_door_L" is a front door; "…_L" on anything that has a left and a right says which it is. */
export function sideOf(name: string, axis: string | undefined): string | null {
  const side = /_([LR])$/.exec(name)?.[1];
  return !side ? null : axis === 'corner' ? `F${side}` : axis === 'lr' ? side : null;
}

/** By the game's own numbers (2 = metal). One without a name here goes over as its number. */
const NODE_MATERIALS = ['', '', '|NM_METAL', '|NM_PLASTIC', '|NM_RUBBER', '|NM_GLASS', '|NM_WOOD'];

/** What else the game has on a row, as row options. Its node materials are numbers by the time the car is built. */
function own(more: GameVehicle['nodes'][number]['more'], materials: readonly string[] = []): Record<string, OptionValue> {
  const out = { ...(more || {}) };
  const material = materials[finite(out.nodeMaterial) ?? -1];
  if (material) out.nodeMaterial = material;
  else if (!materials.length || !((finite(out.nodeMaterial) ?? 0) > 0)) delete out.nodeMaterial;
  return out;
}

/** What sets a node apart from the part's others: a mechanism's point, or one kept from touching. */
export function nodeOptions(n: GameVehicle['nodes'][number]): { options?: Record<string, OptionValue> } {
  const options = { ...(n.loose ? { group: '' } : typeof n.group === 'string' && n.group && n.group.length <= 200 ? { group: n.group } : {}), ...(n.collision === false ? { collision: false } : {}), ...(typeof n.selfCollision === 'boolean' ? { selfCollision: n.selfCollision } : {}), ...own(n.more, NODE_MATERIALS) };
  return Object.keys(options).length ? { options } : {};
}

/** The game's numbers for the beam types a row can ask for. Others (hydros, tyres) come over as plain beams. */
const BEAM_TYPES: Record<number, string> = { 1: '|ANISOTROPIC', 2: '|BOUNDED', 3: '|PRESSURED', 4: '|LBEAM', 7: '|SUPPORT' };

const HYDRO = 6;

/** A beam's own values as row options: a one-way support or a door's limiter has to stay one. */
export function beamOptions([, , spring, damp, strength, deform, , type, precompression, longBound, shortBound, limitSpring, limitDamp, breakGroup, extras]: GameBeam): Record<string, OptionValue> {
  const kind = typeof type === 'number' ? BEAM_TYPES[type] : undefined;
  const all: Record<string, OptionValue | undefined> = {
    beamSpring: finite(spring),
    beamDamp: finite(damp),
    beamStrength: force(strength),
    beamDeform: force(deform),
    beamPrecompression: precompression === 1 ? undefined : finite(precompression),
    ...(kind ? { beamType: kind, beamLongBound: finite(longBound), beamShortBound: finite(shortBound), beamLimitSpring: finite(limitSpring), beamLimitDamp: finite(limitDamp) } : {}),
    breakGroup: typeof breakGroup === 'string' && breakGroup && breakGroup.length <= 200 ? breakGroup : undefined,
    ...Object.fromEntries(Object.entries(extras || {}).map(([k, v]) => [k, typeof v === 'number' ? finite(v) : v])),
  };
  return Object.fromEntries(Object.entries(all).filter((e): e is [string, OptionValue] => e[1] !== undefined));
}

export { isInGame } from '@renderer/diagnostics/inGame';

const barOptions = (t: GameVehicle['torsionbars'][number]) => ({ ...(t.more || {}), spring: t.spring, damp: t.damp, deform: finite(t.deform) ?? 'FLT_MAX', strength: finite(t.strength) ?? 'FLT_MAX', ...(finite(t.angle) ? { precompressionAngle: finite(t.angle)! } : {}) });

/** The beams the rest of the car holds one of its sets with, and the points that set's parts name that the car hasn't got. `asIs`: as the game names things. */
export function homeOfSet(asIs: Pick<GameVehicle, 'nodes' | 'beams'> & Partial<Pick<GameVehicle, 'tris' | 'torsionbars'>>, inGear: ReadonlySet<string>, set: { parts: Readonly<Record<string, unknown>>; anchors: Readonly<Record<string, unknown>> }, taken: Set<string>): SetHome {
  const car = clearOfHubs(asIs as GameVehicle, inGear);
  const toOwn = new Map(asIs.nodes.map((n, i) => [n.id, car.nodes[i]!.id]));
  const partOf = new Map(asIs.nodes.map((n) => [n.id, n.part ?? '']));
  // A hub comes with the game's wheel on it, which no set has: it's the set's that holds it (the Nine's fenders rest on them).
  const says = JSON.stringify(Object.values(set.parts));
  const mine = (id: string) => (partOf.get(id) ?? '') in set.parts || (/^[fr]w\d/.test(id) && inGear.has(partOf.get(id) ?? '') && says.includes(`"${id}"`));
  const joints = asIs.beams.flatMap((b, i) => {
    const [a, z, , , , , part, type] = b;
    // A ram's a ram of its own, a tyre's are the wheel's; each beam goes with the first set it holds.
    if (taken.has(`b${i}`) || a === z || inGear.has(part || '') || (type && !BEAM_TYPES[type]) || !(mine(a) || mine(z))) return [];
    taken.add(`b${i}`);
    const [node, to] = mine(a) ? [a, z] : [z, a];
    const options = beamOptions(b);
    return [{ node, to: toOwn.get(to) ?? to, ...(Object.keys(options).length ? { options } : {}) }];
  });
  // A wheel arch's triangles reach the strut's top: without them there's a hole in the car there.
  const rows = <T>(kind: string, list: readonly T[], at: (x: T) => { ids: readonly string[]; part?: Maybe<string>; options?: Record<string, OptionValue> | undefined }) =>
    list.flatMap((x, i) => {
      const { ids, part, options } = at(x);
      if (taken.has(`${kind}${i}`) || inGear.has(part || '') || new Set(ids).size < 3 || !ids.some(mine)) return [];
      taken.add(`${kind}${i}`);
      return [{ ids: ids.map((id) => (mine(id) ? id : (toOwn.get(id) ?? id))), ...(options && Object.keys(options).length ? { options } : {}) }];
    });
  const tris = rows('t', asIs.tris ?? [], ([a, b, c, part, more]) => ({ ids: [a, b, c], part: part ?? null, options: more ? own(more) : undefined }));
  const bars = rows('r', asIs.torsionbars ?? [], (t) => ({ ids: t.ids, part: t.part ?? null, options: barOptions(t) }));
  return { joints, ...(tris.length ? { tris } : {}), ...(bars.length ? { bars } : {}), without: Object.keys(set.anchors).filter((id) => !partOf.has(id)) };
}

/**
 * The car's own suspensions, engine and gearbox, fitted where they were: the copy is the same car,
 * so nothing is moved to suit. Says which kinds went in.
 */
async function fitDrivenGear(gear: DrivenGear, car: GameVehicle, inGear: ReadonlySet<string>): Promise<Set<string>> {
  const done = new Set<string>();
  const taken = new Set<string>();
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
    const got = data[set.id];
    const home = homeOfSet(car, inGear, { parts: { ...Object.fromEntries(Object.values(choices).map((c) => [c.default, true])), ...got?.parts }, anchors: { ...got?.options?.anchors, ...got?.anchors } }, taken);
    // Set up as it was: its springs, ride height and gears are the configuration's, not the part's usual ones.
    const tuning = tuningOf([...Object.values(got?.parts ?? {}), ...Object.values(got?.options?.parts ?? {})], car.config.vars ?? {});
    const same = { setId: set.id, name: set.name, vehicle: set.vehicleName, type: set.type, sourceId, home, ...(Object.keys(choices).length ? { choices } : {}) };
    projectStore.getState().execute({
      label: `Fit ${set.name}`,
      apply: (d: Project) => {
        // Two sets can have the same setting: the first keeps it with it, and so does the second.
        for (const k of Object.keys(tuning)) delete d.baseVars?.[k];
        if (kind !== 'suspension') {
          d.powertrain[kind] = { ...same, tuning, edits: emptyEdits() };
          return;
        }
        const track = setTrack(data[set.id]?.parts ?? {});
        const n = d.axles.length;
        d.axles.push({ id: `axle_${sourceId}`, name: front ? (n ? 'Second front axle' : 'Front axle') : n > 1 ? `Axle ${n + 1}` : 'Rear axle', y: y!, track: track ?? 1.5, steered: front, tuning, ownMeshes: [], fitted: { ...same, ...(track ? { track } : {}) } });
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
/**
 * A truck's fifth wheel has nodes called fw1l, the names the game gives the hubs of fitted wheels:
 * in a mod with a fitted suspension both would be one node. The car's own get another name, and so do those no mod can use.
 */
export function clearOfHubs(car: GameVehicle, inGear: ReadonlySet<string>): GameVehicle {
  const taken = new Set(car.nodes.map((n) => n.id));
  const named = new Map<string, string>();
  for (const n of car.nodes) {
    if (inGear.has(n.part ?? '')) continue;
    // A name a mod can't keep: the Autobello's "c5 ", a crate's plain numbers.
    const odd = !NODE_ID.test(n.id) && (n.named === true || /[A-Za-z]/.test(n.id));
    if (!odd && !/^[fr]w\d+(l|ll|r|rr)?$/.test(n.id)) continue;
    const plain = n.id.trim().replace(/[^A-Za-z0-9_]+/g, '_');
    let id = odd ? (/[A-Za-z]/.test(plain) ? plain : `n${plain}`) : `own_${n.id}`;
    while (taken.has(id)) id = `own_${id}`;
    taken.add(id);
    named.set(n.id, id);
  }
  if (!named.size) return car;
  const to = (id: string) => named.get(id) ?? id;
  return {
    ...car,
    nodes: car.nodes.map((n) => ({ ...n, id: to(n.id) })),
    beams: car.beams.map(([a, b, ...rest]) => {
      const more = rest[12];
      if (more && typeof more.id3 === 'string') rest[12] = { ...more, id3: to(more.id3) };
      return [to(a), to(b), ...rest] as typeof car.beams[number];
    }),
    tris: car.tris.map(([a, b, c, ...rest]) => [to(a), to(b), to(c), ...rest] as typeof car.tris[number]),
    torsionbars: car.torsionbars.map((t) => ({ ...t, ids: t.ids.map(to) })),
    rails: car.rails.map((r) => ({ ...r, links: r.links.map(to), slides: r.slides.map((s) => ({ ...s, id: to(s.id) })) })),
    latches: car.latches.map((l) => ({ ...l, id1: to(l.id1), id2: to(l.id2) })),
    flexbodies: car.flexbodies.map((f) => ({ ...f, ...(f.nodes ? { nodes: f.nodes.map(to) } : {}) })),
  };
}

export function bringOver(d: Project, tax: Taxonomy, asIs: GameVehicle, inGear: ReadonlySet<string>, drawn: ReadonlyMap<string, string>, keysByMesh: ReadonlyMap<string, string[]>, carried: DrivenCar['carried'] = [], seats: NonNullable<DrivenCar['seats']> = [], files: NonNullable<DrivenCar['files']> = []): string[] {
  const car = clearOfHubs(asIs, inGear);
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
    const named = tax.classifier.classify(jp.replace(new RegExp(`^${car.model}_`), ''));
    // What its catch is called says more than the body it's made for: "doors, hardtop" isn't a roof.
    const doorCatch = car.latches.find((l) => l.part === jp && /^door_[A-Z]{1,2}_coupler$/.test(l.name))?.name.replace(/_coupler$/, '');
    const guess = doorCatch && !tax.entry(named.taxonomyId ?? '')?.openable ? tax.classifier.classify(doorCatch) : named;
    const kind = guess.taxonomyId && tax.entry(guess.taxonomyId) ? guess.taxonomyId : 'trim';
    const part = createPart(d, tax, { taxonomyId: kind, position: guess.position ?? sideOf(doorCatch ?? jp, tax.entry(kind)?.positionAxis), parentPartId: body.id });
    part.displayName = jp;
    partFor.set(jp, part.id);
    // Parts with nodes keep them; the rest ride on the body, as the game draws them.
    d.proxy.parts[part.id] = { mode: 'hull', detail: 0.5, symmetry: true, maxEdge: 0, minEdge: 0, inset: 0, bracing: 'none', attachment: 'bolted', massKg: null, role: nodeCount.get(jp) ? 'own' : 'rides' };
  }
  d.proxy.parts[body.id] = { mode: 'hull', detail: 0.5, symmetry: true, maxEdge: 0, minEdge: 0, inset: 0, bracing: 'none', attachment: 'bolted', massKg: null, role: 'own' };
  // A part with no nodes of its own whose meshes ride on another's (the Burnside's door handles)
  // isn't one here: what else it has goes where its meshes went, or to the part it sits in.
  const partOf = (jp: string | null | undefined): string | undefined => {
    const seen = new Set<string>();
    for (let at = jp || ''; at && !seen.has(at); at = car.tree.find((r) => r.part === at)?.parent ?? '') {
      seen.add(at);
      const here = partFor.get(at) ?? car.flexbodies.filter((f) => f.part === at).map((f) => partFor.get(meshOwner(car, f, inGear))).find(Boolean);
      if (here) return here;
    }
    return undefined;
  };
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
  for (const f of car.flexbodies) if (f.more && !inGear.has(f.part ?? '')) for (const k of keysByMesh.get(f.mesh) ?? []) if (d.assignments[k]) (d.meshOptions ??= {})[k] = f.more;
  d.features.plates = platesOf(car, (f) => (inGear.has(f.part ?? '') ? null : (partFor.get(meshOwner(car, f, inGear)) ?? body.id)));
  const seen = new Set<string>();
  d.nodes = nodes
    .filter((n) => n.pos && NODE_ID.test(n.id) && !seen.has(n.id) && seen.add(n.id))
    .map((n) => ({ id: n.id, partId: partFor.get(n.part ?? '') ?? body.id, pos: n.pos!, weight: finite(n.weight) && n.weight! > 0 ? n.weight! : 25, manual: true, asInGame: true, ...nodeOptions(n) }));
  // A lamp with no points of its own strengthens its fender's (the pickup's indicators): those go with the fender, or they'd be left out.
  const withPoints = new Set(d.nodes.map((n) => n.partId));
  const pointPart = new Map(d.nodes.map((n) => [n.id, n.partId]));
  const beamPart = (id: string | undefined, at: string) => (id && withPoints.has(id) ? id : (pointPart.get(at) ?? body.id));
  // Only the ram's own beam is the ram's: a pop-up lamp's damper and stop are between the same two points.
  const ramBeams = new WeakSet<object>();
  d.beams = car.beams
    .filter(([a, b, , , , , part]) => seen.has(a) && seen.has(b) && a !== b && !inGear.has(part || ''))
    .map((b) => {
      const [id1, id2, , , , , part] = b;
      const options = beamOptions(b);
      const beam = { id1, id2, partId: beamPart(partFor.get(part || ''), id1), kind: 'edge' as const, ...(Object.keys(options).length ? { options } : {}) };
      if (b[7] === HYDRO) ramBeams.add(beam);
      return beam;
    });
  d.tris = car.tris.filter(([a, b, c, part]) => !inGear.has(part || '') && seen.has(a) && seen.has(b) && seen.has(c) && a !== b && b !== c && a !== c).map(([a, b, c, part, more]) => ({ ids: [a, b, c], partId: partFor.get(part || '') ?? body.id, ...(more ? { options: own(more) } : {}) }));
  const system = (partId: string, label: string, sections: System['sections']) => (d.systems ??= []).push({ id: `sys_${d.systems?.length ?? 0}_${partId}`, partId, label, sections });
  const perPart = <T extends { part?: Maybe<string> }>(rows: readonly T[]) => {
    const by = new Map<string, T[]>();
    for (const r of rows) {
      const id = partFor.get(r.part || '') ?? body.id;
      by.set(id, [...(by.get(id) ?? []), r]);
    }
    return by;
  };
  for (const [partId, bars] of perPart(car.torsionbars.filter((t) => !inGear.has(t.part || '') && t.ids.every((id) => seen.has(id))))) {
    system(partId, 'Torsion bars', { torsionbars: [['id1:', 'id2:', 'id3:', 'id4:'], ...bars.map((t) => [...t.ids, barOptions(t)])] });
  }
  // A rail is the part's whose points it runs along, even when only the suspension slides on it.
  const partAt = new Map(nodes.map((n) => [n.id, n.part]));
  for (const [partId, rails] of perPart(car.rails.map((r) => ({ ...r, part: inGear.has(r.part || '') ? partAt.get(r.links[0] ?? '') : r.part, slides: r.slides.map((s) => (inGear.has(s.part || '') ? { ...s, id: '' } : s)) })).filter((r) => NODE_ID.test(r.name) && r.links.length > 1 && r.links.every((id) => seen.has(id)) && r.slides.length))) {
    system(partId, 'Rails', {
      rails: Object.fromEntries(rails.map((r) => [r.name, { 'links:': r.links, looped: r.looped, capped: r.capped }])),
      // A truck's bogie slides on its frame's rails: those rows come with the suspension.
      ...(rails.some((r) => r.slides.some((s) => seen.has(s.id))) ? { slidenodes: [
        ['id:', 'railName', 'attached', 'fixToRail', 'tolerance', 'spring', 'strength', 'capStrength'],
        // With no spring of its own the game takes the car's usual beam's.
        ...rails.flatMap((r) => r.slides.filter((s) => seen.has(s.id)).map((s) => [s.id, r.name, true, s.fixed, s.tolerance, finite(s.spring) ?? 4_300_000, finite(s.strength) ?? 'FLT_MAX', finite(s.strength) ?? 'FLT_MAX'])),
      ] } : {}),
    });
  }
  // Everything else its parts say. A ram there is a ram here, not the plain beam the game made of it.
  const toOwn = new Map(asIs.nodes.map((n, i) => [n.id, car.nodes[i]!.id]));
  // Its configuration's own tuning: each value with the part that has it, the rest (a shared tyre's pressure) in the configuration.
  const saved = Object.fromEntries(Object.entries(asIs.config?.vars ?? {}).filter(([k, v]) => /^\$\w+$/.test(k) && typeof v === 'number' && Number.isFinite(v)));
  const placed = new Set(Object.keys(tuningOf(carried.map((c) => c.sections), saved)));
  const rest = Object.entries(saved).filter(([k]) => !placed.has(k));
  if (rest.length) d.baseVars = Object.fromEntries(rest);
  const plates = (asIs.tree ?? []).filter((r) => r.part && /^licenseplate_design/.test(r.slot));
  if (plates.length) d.baseParts = Object.fromEntries(plates.map((r) => [r.slot, r.part]));
  for (const c of carried) {
    const sections = tunedSections(renameInSections(c.sections, (id) => toOwn.get(id) ?? id), saved);
    const rams = new Set(rowsOf(sections.hydros).rows.map((r) => [textOf(r.values['id1:']), textOf(r.values['id2:'])].sort().join(' ')));
    if (rams.size) d.beams = d.beams.filter((b) => !ramBeams.has(b) || !rams.has([b.id1, b.id2].sort().join(' ')));
    system(partOf(c.part) ?? body.id, c.part.slice(0, 80), sections);
  }
  if (files.length) d.carFiles = files;
  // Who sits where, on the seat the game has them on.
  const places = new Set<string>();
  for (const s of seats) {
    // Some cars seat them from a part of its own with nothing in it (the Autobello's rear bench):
    // then they're on the part whose nodes they hang from.
    const hangs = Object.entries(s.vars).flatMap(([k, v]) => (ATTACH.test(k) && typeof v === 'string' ? [toOwn.get(v) ?? v] : []));
    const under = d.nodes.find((n) => hangs.includes(n.id))?.partId;
    const part = d.parts.find((p) => p.id === partFor.get(s.part)) ?? d.parts.find((p) => p.id === under);
    if (!part || places.has(s.id)) continue;
    places.add(s.id);
    const corner = lowCorner(d.nodes.filter((n) => n.partId === part.id));
    const vars = Object.fromEntries(Object.entries(s.vars).map(([k, v]) => [k, ATTACH.test(k) && typeof v === 'string' ? (toOwn.get(v) ?? v) : v]));
    (part.occupants ??= []).push({ id: s.id, at: s.move.map((m, i) => m - corner[i]!) as [number, number, number], turn: s.turn, vars });
  }
  // What opens, as hinges again.
  // A hood has two: the lock its release lets go, and the catch that still holds it.
  const hinged = new Set<string>();
  const said = (l: (typeof car.latches)[number]) => {
    const own = latchSaid(d.systems?.map((s) => s.sections[l.name]).find(Boolean), [l.id1, l.id2]);
    return own ? { said: own } : {};
  };
  const second = (l: (typeof car.latches)[number]) => (/catch/i.test(l.name) ? 1 : 0);
  for (const latch of [...car.latches].sort((a, b) => second(a) - second(b))) {
    const part = d.parts.find((p) => p.id === partFor.get(latch.part));
    if (!part || part.id === body.id) continue;
    const has = d.hinges.find((h) => h.partId === part.id);
    if (has) {
      if (seen.has(latch.id1) && seen.has(latch.id2) && NODE_ID.test(latch.name) && hinged.add(latch.name)) (has.moreLatches ??= []).push({ name: latch.name, nodes: [latch.id1, latch.id2], strength: typeof latch.strength === 'number' ? latch.strength : has.latchStrength, push: latch.push ?? [0, 0, 0, 0], ...said(latch) });
      continue;
    }
    const moving = new Set([part.id]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const p of d.parts) if (p.parentPartId && moving.has(p.parentPartId) && !moving.has(p.id)) grew = !!moving.add(p.id);
    }
    const found = recoverHinge(part, latch, d.nodes, d.beams, moving);
    if (found.hinge) {
      found.kinds.forEach((kind, i) => (d.beams[i]!.kind = kind));
      d.hinges.push({ id: `h_${part.id}`, ...found.hinge, ...openingOf(latch.name, found.hinge.action), ...said(latch) });
      hinged.add(latch.name);
    } else if (seen.has(latch.id1) && seen.has(latch.id2)) {
      // It opens another way (a truck's bonnet tips forward, a fifth wheel's jaws): the car's own coupler does it, as it is.
      continue;
    } else {
      d.beams = d.beams.filter((_, i) => !found.drop.has(i));
      for (const w of found.weld) d.beams.push({ ...w, partId: part.id, kind: 'attach' });
      shut.push(part.displayName);
    }
  }
  d.systems = d.systems?.flatMap((s) => {
    const sections = withoutLatches(s.sections, new Set(car.latches.filter((l) => hinged.has(l.name) || !seen.has(l.id1) || !seen.has(l.id2)).map((l) => l.name)));
    return Object.keys(sections).length ? [{ ...s, sections }] : [];
  });
  // What can be clicked: its handles, levers and switches. The export gives each seat its own.
  const clicks: Trigger[] = [];
  for (const t of car.triggers) {
    const part = inGear.has(t.part || '') ? undefined : d.parts.find((p) => p.id === partOf(t.part || null));
    if (!part || !ACTION.test(t.action) || !t.pos.every(Number.isFinite) || !t.size.every(Number.isFinite)) continue;
    const hinge = d.hinges.find((h) => h.partId === part.id);
    // A two-door's "door_L" is its front left here.
    const action = hinge && /^door_[LR]$/.test(t.action) ? hinge.action : plainAction(t.action);
    clicks.push({ id: uniqueTriggerId(clicks, t.name), partId: part.id, pos: t.pos, size: t.size.map((x) => Math.max(0.01, Math.abs(x))) as [number, number, number], rotation: [0, 0, 0], action, ...(t.also && Object.entries(t.also).every(([k, v]) => /^action[1-9]$/.test(k) && ACTION.test(v)) ? { also: Object.fromEntries(Object.entries(t.also).map(([k, v]) => [k, plainAction(v)])) } : {}) });
  }
  if (clicks.length) d.triggers = clicks;
  if (typeof car.dragScale === 'number' && car.dragScale >= 0.05 && car.dragScale <= 10 && car.dragScale !== 1) d.proxy.dragScale = Math.round(car.dragScale * 1e4) / 1e4;
  const r = car.refNodes;
  if (r?.ref && r.back && r.left && r.up && seen.has(r.ref)) d.proxy.refNodes = { ref: r.ref, back: r.back, left: r.left, up: r.up, leftCorner: r.leftCorner ?? r.left, rightCorner: r.rightCorner ?? r.ref };
  return shut;
}

/** In the game: the configurations the game has of the car you're in (or of the one this project was made from). */
export async function gameConfigs(): Promise<{ model: string; name: string; current: string | null; configs: { file: string; name: string }[] } | null> {
  return (await game()?.configs?.().catch(() => null)) ?? null;
}

/** In the game: put a configuration of a car on the map, and open it. */
export async function openGameConfigInGame(model: string, config: string): Promise<void> {
  const g = game();
  if (!g) return;
  useUiStore.getState().pushStatus('Putting it on the map…', 'info', 8000);
  try {
    await g.spawn(model, config, true);
    // It's there once the game says it's that car, and its parts have loaded.
    for (let i = 0; i < 80; i++) {
      await new Promise((r) => setTimeout(r, 250));
      const now = await g.configs?.();
      if (now && now.model === model && now.current === config && now.ready) break;
    }
    await openCurrentCar();
  } catch (err) {
    void useDialogStore.getState().showAlert('That configuration didn’t open', err instanceof Error ? err.message : String(err));
  }
}

export async function openCurrentCar(): Promise<void> {
  try {
    await openDrivenCar();
  } catch (err) {
    // Said in full, and left on screen: what went wrong is what there is to go on.
    console.error(`JBeam Forge: opening the car stopped after ${stepsSoFar()}`, err);
    void useDialogStore.getState().showAlert('This car didn’t open all the way', `${err instanceof Error ? err.message : String(err)} What was read so far is still here.`);
  }
}

async function openDrivenCar(): Promise<void> {
  const forge = window.forge as GameForge;
  const ui = useUiStore.getState();
  if (!forge.game) return;
  startSteps();
  const car = await forge.game.vehicle();
  step('asking the game');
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

  step('questions');
  // ---- its suspensions, engine and gearbox, as complete sets: those drive, plain structure doesn't
  ui.pushStatus(`Reading ${car.model}'s suspension, engine and gearbox…`, 'info', 30000);
  const { gear, model, carried, seats, files, skins, engineGroups, spare } = await forge.game.cutCar(car).catch((err: unknown): DrivenCar => {
    console.warn('running gear:', err);
    return { gear: null, model: null, carried: [] };
  });
  step('cutting');
  for (const n of car.nodes) if (engineGroups?.[n.id]) n.more = { ...(n.more || {}), engineGroup: engineGroups[n.id]! };
  // Parts whose own structure isn't copied: the running gear comes as sets, and the export seats the dummies.
  const inGear = new Set(gear?.parts ?? []);
  for (const [part, path] of Object.entries(car.paths)) if (isOccupant(path)) inGear.add(part);

  // ---- the car's models; what the configuration doesn't draw is set aside
  ui.pushStatus(`Bringing in ${car.model}'s models…`, 'info', 20000);
  // The first plate at each end becomes one of ours; a third stays a mesh.
  const ends = new Set<string>();
  const asPlate = new Set(car.flexbodies.filter((f) => !inGear.has(f.part ?? '') && plateEnd(f) && !ends.has(plateEnd(f)!) && ends.add(plateEnd(f)!)));
  const drawn = new Map(car.flexbodies.filter((f) => !inGear.has(f.part ?? '') && !asPlate.has(f)).map((f) => [f.mesh, meshOwner(car, f, inGear)]));
  for (const c of carried) for (const mesh of movedMeshes(c.sections.props)) if (!drawn.has(mesh)) drawn.set(mesh, c.part);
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

  step('models');
  let shut: string[] = [];
  projectStore.getState().execute({ label: `Bring over ${car.model}`, apply: (d: Project) => void (shut = bringOver(d, currentTaxonomy(), car, inGear, drawn, keysByMesh, carried, seats, files)) });
  const paints = paintsFromGame(Array.isArray(car.paints) ? {} : (car.paints ?? {}), Array.isArray(car.worn) ? car.worn : []);
  if (paints.list.length) projectStore.getState().execute({ label: `${car.model}'s paints`, apply: (d: Project) => void (d.paints = paints) });
  if (skins?.length) projectStore.getState().execute({ label: `${car.model}'s paint designs`, apply: (d: Project) => void (d.features.gameSkins = skins) });
  const spares = (spare ?? []).flatMap((m) => keysByMesh.get(m) ?? []);
  if (spares.length) projectStore.getState().execute({ label: `${car.model}'s spare pieces`, apply: (d: Project) => void (d.spareMeshes = spares) });
  step('structure');
  const fitted = gear ? await fitDrivenGear(gear, car, inGear) : new Set<string>();
  const missing = (['suspension', 'engine', 'gearbox'] as const).filter((k) => !fitted.has(k));
  const doc = projectStore.getState().doc;
  ui.pushStatus(`${car.model}: ${doc?.parts.length ?? 0} parts, ${doc?.nodes.length ?? 0} nodes, ${doc?.beams.length ?? 0} beams, as the game has it.${shut.length ? ` ${shut.join(', ')} can’t open: add a hinge in Moving parts.` : ''} ${!missing.length ? 'Its own suspension, engine and gearbox are fitted: Drive it works as it is.' : `To drive it, fit ${missing.map((k) => (k === 'suspension' ? 'a suspension' : k === 'engine' ? 'an engine' : 'a gearbox')).join(' and ')} in ${missing.includes('suspension') ? 'Suspension' : 'Engine'}.`}`, shut.length || missing.length ? 'warning' : 'success', 12000);
  carIsCurrent();
  step('fitting');
  console.info(`JBeam Forge: opened ${car.model} in ${stepsSoFar()}`);
}

type Game = {
  /** In the game only: the desktop app has every car's parts already. */
  cars?: () => Promise<GameCar[]>;
  takeSets?: (cars: readonly GameCar[], onCar: (car: GameCar, i: number) => boolean) => Promise<{ added: number; failed: string[] }>;
  /** The game's configurations of the car (`ready`: it's on the map, all of it). */
  configs?: () => Promise<{ model: string; name: string; current: string | null; ready: boolean; configs: { file: string; name: string }[] } | null>;
  look?: (look: WorldLook | null) => Promise<void>;
  car?: () => Promise<{ id: number; model: string; config: string } | null>;
  telemetry?: () => Promise<unknown>;
  model?: () => Promise<string | null>;
  library?: (kind: ContentKind) => Promise<GameLibraryItem[]>;
  libraryRemove?: (kind: ContentKind, paths: string[]) => Promise<void>;
  checksStatus?: () => Promise<{ stage: string; checks: Record<string, CheckResult> } | null>;
  spawn: (model: string, config?: string, stay?: boolean) => Promise<void>; measure: (model: string, config?: string) => Promise<unknown>; checks?: (wait?: number, only?: string[]) => Promise<unknown>; tune?: (set: Tune) => Promise<void>; tuned?: () => Promise<{ set: Tune; found?: TuneFound } | null>; close: () => Promise<void>; draw: (s: { nodes: [number, number, number][]; beams: [number, number][] } | null) => Promise<void> };
export const gameApi = () => game();
const game = (): Game | undefined => (window.forge as GameForge & { game?: Game }).game ?? (useLiveLink.getState().connected ? linkedGame : undefined);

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

/** In the game: install the mod as it is now and drive it, in the game's own physics. What goes wrong is said. */
export async function testInGame(opts: { spawn?: boolean; stay?: boolean } = {}): Promise<boolean> {
  try {
    return await installAndDrive(opts);
  } catch (err) {
    console.error('JBeam Forge: putting the car on the map stopped', err);
    void useDialogStore.getState().showAlert('This car didn’t make it onto the map', `${err instanceof Error ? err.message : String(err)} Your project is unchanged.`);
    return false;
  }
}

/**
 * The car's models are read again each time the panel comes back (the game takes it down when the car
 * is swapped). A car put in the game before they're in would go without them, so wait for them.
 */
export async function modelsIn(limit = 120_000): Promise<boolean> {
  const left = () => {
    const { sources } = useSceneStore.getState();
    return (projectStore.getState().doc?.sources ?? []).some((s) => !sources[s.id] || sources[s.id]!.status === 'loading');
  };
  for (const until = Date.now() + limit; left(); ) {
    if (Date.now() > until) return false;
    await new Promise((r) => setTimeout(r, 100));
  }
  return true;
}

async function installAndDrive(opts: { spawn?: boolean; stay?: boolean }): Promise<boolean> {
  const ui = useUiStore.getState();
  const g = game();
  const doc = projectStore.getState().doc;
  if (!g || !doc) return false;
  if (!(await modelsIn())) {
    ui.pushStatus('The car’s models are still being read. Try again in a moment.', 'warning', 8000);
    return false;
  }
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
  const clashes = r.clashes ?? [];
  if (clashes.join() !== useLiveCar.getState().clashes.join()) {
    useLiveCar.setState({ clashes });
    if (clashes.length) ui.pushStatus(`${clashes.join(', ')} in your mods folder also ${clashes.length === 1 ? 'has' : 'have'} a car named ${bundle.slug}. The game mixes them, so your changes may not show: turn ${clashes.length === 1 ? 'it' : 'them'} off in the game's Mods menu.`, 'danger', 15_000);
  }
  if ((doc.meta.modKind ?? 'vehicle') !== 'vehicle') {
    ui.pushStatus(`Installed to ${r.path}. Spawn the car it's for and pick it in the parts menu.`, 'success', 9000);
    return true;
  }
  if (opts.spawn === false) return true;
  await g.spawn(doc.meta.slug, undefined, opts.stay);
  if (!opts.stay) await g.close();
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
