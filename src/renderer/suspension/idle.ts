import { projectStore } from '@renderer/app/stores/project';
import { useSceneStore } from '@renderer/app/stores/scene';
import { idleMeshes } from '@shared/suspension/fittedMeshes';
import type { SetChoices } from '@shared/suspension/options';
import type { Project } from '@shared/project/schema';
import { useSetData } from './commands';

/** Every fitted set, with what was chosen for its slots. */
function fittings(doc: Project): { setId: string; sourceId: string; choices?: SetChoices | undefined }[] {
  const pt = doc.powertrain;
  return [...doc.axles.flatMap((a) => [...(a.fitted ? [a.fitted] : []), ...(a.alternates ?? [])]), ...[pt.engine, pt.gearbox].filter((x) => x !== null && x !== undefined), ...(pt.alternates ?? [])];
}

/** The models of fitted sets' optional parts that aren't on the car (hidden), or not in the mod at all (unused). By mesh key. */
export function idleKeys(doc: Project): { hidden: Set<string>; unused: Set<string> } {
  const out = { hidden: new Set<string>(), unused: new Set<string>() };
  for (const f of fittings(doc)) {
    const data = useSetData.getState().data[f.setId];
    if (!data) continue;
    const idle = idleMeshes(data, f.choices);
    for (const k of ['hidden', 'unused'] as const) for (const m of idle[k]) out[k].add(`${f.sourceId}:${m}`);
  }
  return out;
}

/** Keep the 3D view to the parts that are fitted, as they're chosen. What the user hid or showed by hand stays. */
export function watchIdleMeshes(): () => void {
  let before = new Set<string>();
  const sync = () => {
    const doc = projectStore.getState().doc;
    const { sources, setHidden } = useSceneStore.getState();
    const here = new Set(Object.values(sources).flatMap((s) => s.meshes.map((m) => m.key)));
    const now = doc ? new Set([...idleKeys(doc).hidden].filter((k) => here.has(k))) : new Set<string>();
    const ignored = new Set(doc?.ignoredMeshes ?? []);
    const show = [...before].filter((k) => !now.has(k) && here.has(k) && !ignored.has(k));
    const hide = [...now].filter((k) => !before.has(k));
    before = now;
    if (show.length) setHidden(show, false);
    if (hide.length) setHidden(hide, true);
  };
  sync();
  const offs = [
    projectStore.subscribe((s, p) => {
      if (s.doc?.axles !== p.doc?.axles || s.doc?.powertrain !== p.doc?.powertrain) sync();
    }),
    useSceneStore.subscribe((s, p) => {
      if (s.sources !== p.sources) sync();
    }),
    useSetData.subscribe((s, p) => {
      if (s.data !== p.data) sync();
    }),
  ];
  return () => offs.forEach((off) => off());
}
