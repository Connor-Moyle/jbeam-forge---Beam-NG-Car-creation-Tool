import { namesInTheMod } from '@renderer/export/exportFlow';
import { create } from 'zustand';
import { projectStore } from '@renderer/app/stores/project';
import { useSceneStore } from '@renderer/app/stores/scene';
import { useUiStore } from '@renderer/app/stores/ui';
import { gameApi, testInGame } from './currentCar';

/**
 * The project's car, standing in the game while it's worked on: whether the car there is this one,
 * whether it still matches the project, and putting the changes on it, when asked or as they're made.
 */

type Doc = ReturnType<typeof projectStore.getState>['doc'];

interface LiveCar {
  /** The viewport shows the game's own picture (else the model drawn here). */
  real: boolean;
  /** The car in the game is this project's. */
  here: boolean;
  /** The project as the car in the game has it. */
  applied: Doc;
  /** Put every change on the car as it's made. */
  auto: boolean;
  busy: boolean;
  /** Other mods with a car of the same name: the game mixes them, and changes made here may not show. */
  clashes: string[];
  setReal: (on: boolean) => void;
  setAuto: (on: boolean) => void;
}

/** Wait this long after the last change before updating the car: a drag is one change, not fifty. */
export const AUTO_MS = 1200;

export const useLiveCar = create<LiveCar>((set) => ({
  real: true,
  here: false,
  applied: null,
  auto: false,
  busy: false,
  clashes: [],
  setReal: (real) => set({ real }),
  setAuto: (auto) => {
    set({ auto });
    if (auto) later();
  },
}));

/** The car in the game is this project's: the exported one, or the one it was opened from. */
export function isThisCar(model: string | null | undefined, doc: Doc): boolean {
  if (!model || !doc) return false;
  return model === doc.meta.slug || `${model}_edit`.toLowerCase().replace(/[^a-z0-9_]+/g, '_').slice(0, 60) === doc.meta.slug;
}

/** Ask the game which car is there. */
export async function lookForCar(): Promise<boolean> {
  const car = await gameApi()?.car?.().catch(() => null);
  const doc = projectStore.getState().doc;
  const here = isThisCar(car?.model, doc);
  if (here !== useLiveCar.getState().here) useLiveCar.setState(here ? { here } : { here, applied: null });
  return here;
}

/** The car that's there is as the project has it now (it was just opened from it). */
export const carIsCurrent = (): void => useLiveCar.setState({ applied: projectStore.getState().doc });

let again = false;

/** Put the project on the car in the game, as it is now. The panel stays open. */
export async function applyToCar(): Promise<boolean> {
  if (useLiveCar.getState().busy) {
    again = true;
    return false;
  }
  const doc = projectStore.getState().doc;
  if (!doc) return false;
  useLiveCar.setState({ busy: true });
  try {
    const done = await testInGame({ stay: true });
    if (done) useLiveCar.setState({ applied: doc, here: true });
    // What stands in the way has been said once: not again after every change.
    else if (useLiveCar.getState().auto) useLiveCar.setState({ auto: false });
    return done;
  } catch (err) {
    useLiveCar.setState({ auto: false });
    useUiStore.getState().pushStatus(`The car in the game could not be updated: ${err instanceof Error ? err.message : String(err)}`, 'danger', 9000);
    return false;
  } finally {
    useLiveCar.setState({ busy: false });
    if (again) {
      again = false;
      later();
    }
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
function later(): void {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const s = useLiveCar.getState();
    if (s.auto && s.applied !== projectStore.getState().doc) void applyToCar();
  }, AUTO_MS);
}

/** Follow the project: another project starts over, a change updates the car when that's on. */
export function followProject(): () => void {
  return projectStore.subscribe((s, prev) => {
    if (s.doc === prev.doc) return;
    if (s.doc?.meta.slug !== prev.doc?.meta.slug) useLiveCar.setState({ applied: null, here: false });
    else if (useLiveCar.getState().auto) later();
  });
}

let worked: { hidden: unknown; sources: unknown; focus: unknown; doc: unknown; view: unknown; out: ReturnType<typeof fades> } | null = null;

/** Which of the car's meshes fade in the game's picture, as Show and the scene tree have them. */
export function fades(): { faded: string; alpha: number; hide: string[]; show: string[] } {
  const { view } = useUiStore.getState();
  const { hidden, sources, focus } = useSceneStore.getState();
  const doc = projectStore.getState().doc;
  if (worked && worked.hidden === hidden && worked.sources === sources && worked.focus === focus && worked.doc === doc && worked.view === view) return worked.out;
  const ours = namesInTheMod();
  const all = Object.values(sources).flatMap((s) => s.meshes);
  // The game's own name on the car it was opened from, ours on the one exported from here.
  const theirs = (m: { name: string }) => m.name.replace(/\.\d{3}$/, '');
  const named = (meshes: typeof all) => meshes.flatMap((m) => [theirs(m), ours.get(m.key)]).filter((n): n is string => !!n);
  // Another engine the car offers can have meshes called like the fitted one's: hiding its doesn't hide those.
  const seen = new Set(all.filter((m) => !hidden[m.key]).map(theirs));
  const hide = [...new Set([...named(all.filter((m) => hidden[m.key]))])].filter((n) => !seen.has(n));
  const inFocus = focus ? new Set(focus.meshKeys) : null;
  const show = inFocus ? named(all.filter((m) => inFocus.has(m.key) && !hidden[m.key])) : [];
  const alpha = !view.mesh ? 0 : view.xray || inFocus ? 0.25 : 1;
  const out = { faded: JSON.stringify([alpha, hide, show]), alpha, hide, show: view.mesh ? show : [] };
  worked = { hidden, sources, focus, doc, view, out };
  return out;
}
