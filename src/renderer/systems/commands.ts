import { create } from 'zustand';
import { projectStore } from '@renderer/app/stores/project';
import { useUiStore } from '@renderer/app/stores/ui';
import { useEditStore } from '@renderer/structure/editStore';
import { useSetData } from '@renderer/suspension/commands';
import { bodyPart } from '@shared/export/jbeam';
import { currentTaxonomy } from '@renderer/parts/taxonomy';
import { isJbeamObject, type JbeamObject } from '@shared/jbeam/parse';
import type { Project } from '@shared/project/schema';
import { devicesIn, namesIn, start, systemProblems } from '@shared/systems/catalogue';
import { addCoupler, changeCoupler, couplerProblem, removeCoupler, type Coupler } from '@shared/systems/couplers';
import { rowsOf, tableOf, textOf } from '@shared/systems/sections';
import type { System } from '@shared/systems/schema';

/** The Systems workspace's commands: couplers and the game's other sections, each change one undo step. */

export type SystemPick = { kind: 'coupler'; node: string } | { kind: 'system'; id: string } | { kind: 'file'; path: string } | null;
export const useSystemsUi = create<{ picked: SystemPick; pick: (p: SystemPick) => void }>()((set) => ({ picked: null, pick: (picked) => set({ picked }) }));

const run = (label: string, apply: (d: Project) => void, coalesce?: string) => projectStore.getState().execute({ label, apply, ...(coalesce ? { coalesce } : {}) });
const say = (text: string, tone: 'info' | 'success' | 'warning' = 'warning') => useUiStore.getState().pushStatus(text, tone, 8000);
const body = (doc: Project) => bodyPart(doc, currentTaxonomy()) ?? doc.parts[0];

export function newCoupler(nodes: readonly string[]): void {
  const doc = projectStore.getState().doc;
  if (!doc) return;
  const problem = couplerProblem(doc, nodes);
  if (problem) return say(problem);
  run(nodes.length === 2 ? `Couple ${nodes[0]} to ${nodes[1]}` : `Make ${nodes[0]} a hitch`, (d) => void addCoupler(d, nodes));
  useSystemsUi.getState().pick({ kind: 'coupler', node: nodes[0]! });
}

export function editCoupler(node: string, patch: Partial<Omit<Coupler, 'node'>>): void {
  run(`Change coupler ${node}`, (d) => changeCoupler(d, node, patch), `coupler:${node}:${Object.keys(patch).join(',')}`);
}

export function deleteCoupler(node: string): void {
  run(`Remove coupler ${node}`, (d) => removeCoupler(d, node));
  const { picked, pick } = useSystemsUi.getState();
  if (picked?.kind === 'coupler' && picked.node === node) pick(null);
}

/** A device or tank of a fitted engine, gearbox or suspension, as the game has it. */
export interface GameSystem {
  set: string;
  section: string;
  name: string;
  type: string;
  sections: System['sections'];
}

/** What the export would leave out or the game couldn't join up, of the systems on the car. */
export function systemIssues(doc: Project, fitted: readonly GameSystem[]): { id: string; text: string }[] {
  const ids = new Set(doc.nodes.map((n) => n.id));
  return systemProblems(
    (doc.systems ?? []).filter((s) => Object.keys(s.sections).length),
    fitted.map((f) => f.sections),
    // A fitted set's nodes are the game's: one that isn't here may be one of those.
    (id) => ids.has(id) || (fitted.length > 0 && /^([a-z]\d?_|[fr]w)/.test(id)),
  );
}

/** Everything the fitted sets bring that can be changed here: their devices and tanks, each with its settings. */
export function fittedSystems(doc: Project, data: Record<string, { parts: Record<string, JbeamObject> } | undefined>): GameSystem[] {
  const sets = [...doc.axles.map((a) => a.fitted), doc.powertrain.engine, doc.powertrain.gearbox].filter((s) => !!s);
  const out: GameSystem[] = [];
  const seen = new Set<string>();
  for (const set of sets) {
    const parts = Object.values(data[set.setId]?.parts ?? {});
    for (const part of parts)
      for (const section of ['powertrain', 'energyStorage'] as const) {
        const { header, rows } = rowsOf(part[section]);
        for (const r of rows) {
          const name = r.values.name;
          if (typeof name !== 'string' || seen.has(`${section}:${name}`)) continue;
          seen.add(`${section}:${name}`);
          const own = parts.map((p) => p[name]).find((v) => isJbeamObject(v ?? null));
          out.push({ set: set.name, section, name, type: textOf(r.values.type), sections: { [section]: tableOf(header, [r]), ...(own ? { [name]: own } : {}) } });
        }
      }
  }
  return out;
}

/** Every section list on the car: the fitted sets' and the systems' (what names are taken, what can turn what). */
export function carSections(doc: Project): System['sections'][] {
  return [...fittedSystems(doc, useSetData.getState().data).map((s) => s.sections), ...(doc.systems ?? []).filter((s) => !s.off).map((s) => s.sections)];
}

function put(label: string, sections: System['sections'], partId?: string, replaces = false): string | null {
  const doc = projectStore.getState().doc;
  const part = partId ?? (doc ? body(doc)?.id : undefined);
  if (!doc || !part) {
    say('Make a part first: a system is written into a part’s file.');
    return null;
  }
  const id = `sys_${crypto.randomUUID().slice(0, 8)}`;
  run(`Add ${label}`, (d) => void (d.systems = [...(d.systems ?? []), { id, partId: part, label: label.slice(0, 80), sections, ...(replaces ? { replaces } : {}) }]));
  useSystemsUi.getState().pick({ kind: 'system', id });
  return id;
}

export function addSystem(starter: string): string | null {
  const doc = projectStore.getState().doc;
  if (!doc) return null;
  const car = carSections(doc);
  const nodes = useEditStore.getState().nodes;
  const devices = devicesIn(car);
  const turned = new Set(devices.map((d) => d.input));
  // The last device of the line is the likeliest to turn the new one.
  const input = devices.filter((d) => !turned.has(d.name)).pop()?.name;
  const { label, sections } = start(starter, { taken: namesIn(car), nodes, ...(input ? { input } : {}) });
  return put(label, sections, nodes.length ? doc.nodes.find((n) => n.id === nodes[0])?.partId : undefined);
}

/** An empty section by name: anything the lists don't have. */
export const addSection = (name: string) => put(name, { [name]: {} });

/** Change one of the game's own: a copy of it here, which takes its place in the car. */
export const changeGameSystem = (s: GameSystem) => put(s.name, structuredClone(s.sections), undefined, true);

/** Take one of the game's own out of the car, or put it back. */
export function removeGameSystem(name: string, out: boolean): void {
  run(out ? `Leave out ${name}` : `Put ${name} back`, (d) => {
    for (const s of d.systems ?? []) if (s.remove) s.remove = s.remove.filter((n) => n !== name);
    const list = (d.systems ?? []).filter((s) => !s.remove || s.remove.length || Object.keys(s.sections).length);
    const part = body(d);
    if (out && part) {
      const had = list.find((s) => s.remove && !Object.keys(s.sections).length);
      if (had) had.remove = [...had.remove!, name];
      else list.push({ id: `sys_${crypto.randomUUID().slice(0, 8)}`, partId: part.id, label: 'Left out of the car', sections: {}, remove: [name] });
    }
    d.systems = list;
  });
}

export function updateSystem(id: string, patch: Partial<Omit<System, 'id'>>, label = 'Change system'): void {
  run(
    label,
    (d) => {
      const s = d.systems?.find((x) => x.id === id);
      if (s) Object.assign(s, patch);
    },
    `system:${id}:${label}`,
  );
}

/** The car's own Lua, input actions and key maps. */
export function saveCarFile(path: string, text: string): void {
  run(`Change ${path}`, (d) => {
    const f = d.carFiles?.find((x) => x.path === path);
    if (f) f.text = text;
  });
}

export function removeCarFile(path: string): void {
  run(`Remove ${path}`, (d) => {
    d.carFiles = (d.carFiles ?? []).filter((f) => f.path !== path);
    if (!d.carFiles.length) delete d.carFiles;
  });
  const { picked, pick } = useSystemsUi.getState();
  if (picked?.kind === 'file' && picked.path === path) pick(null);
}

export function removeSystem(id: string): void {
  run('Remove system', (d) => void (d.systems = (d.systems ?? []).filter((s) => s.id !== id)));
  const { picked, pick } = useSystemsUi.getState();
  if (picked?.kind === 'system' && picked.id === id) pick(null);
}

export function duplicateSystem(id: string): void {
  const s = projectStore.getState().doc?.systems?.find((x) => x.id === id);
  if (s) put(`${s.label} copy`, structuredClone(s.sections), s.partId);
}
