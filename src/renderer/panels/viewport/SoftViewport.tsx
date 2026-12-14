import { useEffect, useRef, type ReactNode } from 'react';
import { FileInput, RefreshCw } from 'lucide-react';
import { editKey } from './editKeys';
import { registerViewport } from './registry';
import { seeThrough } from './engineView';
import { SoftView } from './softView';
import { dragInView, MAX_PITCH, nudgeAxes, pickNode, project, type P3 } from './softScene';
import { gameApi } from '@ingame/currentCar';
import { applyToCar, fades, followProject, lookForCar, useLiveCar } from '@ingame/liveCar';
import { ALL_CAPS } from '@renderer/import/textures';
import { isKey } from '@renderer/app/keys';
import { projectStore, useProjectStore } from '@renderer/app/stores/project';
import { allMeshes, useSceneStore } from '@renderer/app/stores/scene';
import { useSettingsStore } from '@renderer/app/stores/settings';
import { useUiStore } from '@renderer/app/stores/ui';
import { startImport } from '@renderer/import/importFlow';
import { assignMaterial, MIME_MATERIAL } from '@renderer/materials/commands';
import { exitFocus, focusMesh, focusSelection, refreshFocus } from '@renderer/parts/focus';
import { dragNode, onSimFrame } from '@renderer/sim/simSession';
import { startEngineOptionSync } from '@renderer/powertrain/commands';
import { moveSelection, previewSelectionMove } from '@renderer/structure/editCommands';
import { useEditStore } from '@renderer/structure/editStore';
import { placeTrigger, useTriggerUi } from '@renderer/triggers/commands';
import { Button } from '@renderer/ui/components/Button';
import { Toggle } from '@renderer/ui/components/Toggle';
import { iconSize } from '@renderer/ui/tokens';
import styles from './ViewportPanel.module.css';

/**
 * The 3D view where there is no WebGL (inside BeamNG 0.40, or a PC whose graphics driver has none):
 * look round, pick meshes and parts, edit and move nodes and beams, place triggers and watch Test
 * Mode. Painting, cutting meshes and the transform arrows need the graphics card.
 */

const VIEWS = [
  { label: '3D', title: 'Three-quarter view', yaw: 35, pitch: 20 },
  { label: 'Front', title: 'From the front', yaw: 0, pitch: 0 },
  { label: 'Left', title: 'From the car’s left', yaw: 90, pitch: 0 },
  { label: 'Right', title: 'From the car’s right', yaw: -90, pitch: 0 },
  { label: 'Rear', title: 'From behind', yaw: 180, pitch: 0 },
  { label: 'Top', title: 'From above', yaw: 180, pitch: MAX_PITCH },
] as const;

interface Drag {
  mode: 'orbit' | 'pan' | 'box' | 'nodes' | 'sim';
  /** Where it began, in canvas pixels. */
  x: number;
  y: number;
  lastX: number;
  lastY: number;
  /** Moved far enough not to be a click. */
  far: boolean;
  depth: number;
  grabbed?: { node: number; pos: P3 };
}

/** What a click or box does to the selection: on its own, with Shift, with Ctrl. */
const opOf = (e: MouseEvent) => (e.ctrlKey || e.metaKey ? 'subtract' : e.shiftKey ? 'add' : 'replace');

/** Where the view was when it came down (the game takes the panel down when the car is swapped), and for which project. */
let left: { slug: string | undefined; camera: SoftView['camera'] } | null = null;

export function SoftViewport({ children }: { children?: ReactNode }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<SoftView | null>(null);
  const live = useLiveCar();
  const stale = useProjectStore((s) => !!s.doc && s.doc !== live.applied);
  const hasNodes = useProjectStore((s) => !!s.doc?.nodes.length);
  const inWorld = !!gameApi()?.look && live.real && live.here;
  const hasMeshes = useSceneStore((s) => Object.values(s.sources).some((src) => src.meshes.length > 0));

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const view = new SoftView(canvas, host);
    viewRef.current = view;
    const off: (() => void)[] = [];
    startEngineOptionSync();
    view.resize();
    view.frame();
    const back = !!left?.slug && left.slug === projectStore.getState().doc?.meta.slug;
    if (back) view.camera = left!.camera;
    const sizes = new ResizeObserver(() => view.resize());
    sizes.observe(host);
    off.push(() => sizes.disconnect());

    // What changed decides what is drawn again: the model, or only what lies over it.
    // Back where it was: the models are read again one by one, and the first to arrive isn't a new car to look at.
    // Until they're all in, each that arrives puts the whole of the car in view, unless the view was moved by hand.
    let framed: SoftView['camera'] | null = null;
    let had = back || allMeshes(useSceneStore.getState().sources).length > 0;
    off.push(
      useSceneStore.subscribe((s, prev) => {
        if (s.sources !== prev.sources) {
          const has = allMeshes(s.sources).length > 0;
          if (has && (!had || framed === view.camera)) {
            view.frame();
            framed = Object.values(s.sources).some((src) => src.status === 'loading') ? view.camera : null;
          }
          had = has || back;
        }
        if (s.frameRequest !== prev.frameRequest) view.frame(s.frameRequest.keys, s.frameRequest.box);
        if (s.sources !== prev.sources || s.hidden !== prev.hidden || s.selection !== prev.selection || s.focus !== prev.focus) view.redraw();
      }),
      projectStore.subscribe((s, prev) => {
        if (s.doc === prev.doc) return;
        refreshFocus();
        if (s.doc?.materials !== prev.doc?.materials || s.doc?.materialSlots !== prev.doc?.materialSlots) view.redraw();
        else view.overlay();
      }),
      useUiStore.subscribe((s, prev) => {
        if (s.view !== prev.view) view.redraw();
      }),
      useEditStore.subscribe((s, prev) => {
        if (s.frameRequest && s.frameRequest !== prev.frameRequest) {
          const want = new Set(s.frameRequest.nodes);
          view.framePoints(view.nodes().flatMap((n) => (want.has(n.id) ? [n.pos] : [])));
        } else view.overlay();
      }),
      useTriggerUi.subscribe(() => view.overlay()),
      useSettingsStore.subscribe((s, prev) => {
        if (s.settings === prev.settings || !s.settings) return;
        view.camera = { ...view.camera, fov: s.settings.cameraFov };
        view.resize();
        view.redraw();
      }),
      onSimFrame((f) => view.setSim(f)),
      registerViewport({ capture: (w, h) => view.capture(w, h), captureStudio: (o) => view.studio(o), textureCaps: () => ALL_CAPS }),
    );

    let drag: Drag | null = null;
    /** Where the pointer is on the canvas. The game draws its screens scaled, so the box says how many pixels that is. */
    const local = (e: MouseEvent): [number, number] => {
      const r = canvas.getBoundingClientRect();
      return [((e.clientX - r.left) * canvas.width) / Math.max(1, r.width), ((e.clientY - r.top) * canvas.height) / Math.max(1, r.height)];
    };

    /** Left: look round, or select and move while editing nodes, or pull the running test. Right and middle move the view. */
    const begin = (e: PointerEvent, x: number, y: number): Pick<Drag, 'mode' | 'depth' | 'grabbed'> => {
      const edit = useEditStore.getState();
      if (e.button === 1 || (e.button === 2 && (e.shiftKey || !edit.active))) return { mode: 'pan', depth: 1 };
      if (e.button !== 0 || e.altKey) return { mode: 'orbit', depth: 1 };
      const grabbed = view.simNodeAt(x, y);
      if (grabbed) return { mode: 'sim', depth: grabbed.depth, grabbed };
      if (!edit.active) return { mode: 'orbit', depth: 1 };
      const nodes = view.nodes();
      const on = pickNode(nodes, view.lens(), x, y);
      const held = on && opOf(e) === 'replace' && edit.nodes.includes(on) ? nodes.find((n) => n.id === on) : undefined;
      return held ? { mode: 'nodes', depth: project(view.lens(), held.pos)?.[2] ?? 1 } : { mode: 'box', depth: 1 };
    };
    const onDown = (e: PointerEvent) => {
      if (e.target !== canvas) return;
      const [x, y] = local(e);
      drag = { ...begin(e, x, y), x, y, lastX: e.clientX, lastY: e.clientY, far: false };
      host.focus({ preventScroll: true });
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // a pointer that is already gone
      }
      e.preventDefault();
    };
    const onMove = (e: PointerEvent) => {
      if (!drag) return;
      const [x, y] = local(e);
      if (!drag.far && Math.hypot(x - drag.x, y - drag.y) < 4) return;
      drag.far = true;
      const dx = e.clientX - drag.lastX;
      const dy = e.clientY - drag.lastY;
      drag.lastX = e.clientX;
      drag.lastY = e.clientY;
      if (drag.mode === 'orbit') view.orbit(dx, dy);
      else if (drag.mode === 'pan') view.pan(dx, dy);
      else if (drag.mode === 'box') {
        view.box = [drag.x, drag.y, x, y];
        view.overlay();
      } else {
        const d = dragInView(view.lens(), x - drag.x, y - drag.y, drag.depth);
        if (drag.mode === 'nodes') previewSelectionMove(d);
        else if (drag.grabbed) {
          const p = drag.grabbed.pos;
          dragNode(drag.grabbed.node, [p[0] + d[0], p[1] + d[1], p[2] + d[2]]);
        }
      }
    };
    const click = (e: PointerEvent, x: number, y: number) => {
      const edit = useEditStore.getState();
      const op = opOf(e);
      const t = useTriggerUi.getState();
      if (t.placing && t.selected) {
        const hit = view.pick(x, y);
        if (hit) placeTrigger(t.selected, hit.point, hit.normal);
        return;
      }
      if (edit.active) {
        const { node, beam } = view.structureAt(x, y);
        if (node || beam) edit.select(node ? [node] : [], beam ? [beam] : [], op);
        else if (op === 'replace') edit.clear();
        return;
      }
      const key = view.pick(x, y)?.key;
      if (key) useSceneStore.getState().select([key], op === 'subtract' ? 'toggle' : op);
      else if (op === 'replace') useSceneStore.getState().select([]);
    };
    const onUp = (e: PointerEvent) => {
      const d = drag;
      drag = null;
      if (!d) return;
      const [x, y] = local(e);
      const kept = e.type === 'pointerup';
      if (d.mode === 'sim') dragNode(null);
      else if (!d.far) {
        if (kept && e.button === 0) click(e, x, y);
      } else if (d.mode === 'box') {
        const nodes = view.nodesInBox();
        view.box = null;
        if (kept) useEditStore.getState().select(nodes, [], opOf(e));
        view.overlay();
      } else if (d.mode === 'nodes') {
        previewSelectionMove(null);
        const by = dragInView(view.lens(), x - d.x, y - d.y, d.depth);
        if (kept && Math.hypot(...by) > 1e-6) moveSelection(by);
      }
    };
    const onDouble = (e: MouseEvent) => {
      if (e.target !== canvas || useEditStore.getState().active) return;
      const hit = view.pick(...local(e));
      if (hit) focusMesh(hit.key);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      view.zoom(e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY, ...local(e));
    };
    const onKey = (e: KeyboardEvent) => {
      const edit = useEditStore.getState();
      if (isKey(e, 'editMode')) edit.setActive(!edit.active);
      else if (edit.active && editKey(e, () => nudgeAxes(view.lens()))) {
        // done
      } else if (isKey(e, 'focus')) {
        if (!focusSelection()) view.frame(useSceneStore.getState().selection);
      } else if (isKey(e, 'cancel')) {
        if (!exitFocus()) return;
      } else if (isKey(e, 'frameAll')) view.frame();
      else return;
      e.preventDefault();
    };
    // Drop a material from the Materials panel onto a mesh (onto the whole selection if it's part of it).
    const onDragOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes(MIME_MATERIAL)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    };
    const onDrop = (e: DragEvent) => {
      const material = e.dataTransfer?.getData(MIME_MATERIAL);
      const key = material ? view.pick(...local(e))?.key : undefined;
      if (!material || !key) return;
      e.preventDefault();
      const selection = useSceneStore.getState().selection;
      assignMaterial(material, selection.includes(key) ? selection : [key]);
    };
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions) => {
      host.addEventListener(type, fn, options);
      off.push(() => host.removeEventListener(type, fn));
    };
    on('pointerdown', onDown);
    on('pointermove', onMove);
    on('pointerup', onUp);
    on('pointercancel', onUp);
    on('dblclick', onDouble);
    on('wheel', onWheel, { passive: false });
    on('keydown', onKey);
    on('contextmenu', (e) => e.preventDefault());
    on('dragover', onDragOver);
    on('drop', onDrop);

    return () => {
      for (const f of off) f();
      left = { slug: projectStore.getState().doc?.meta.slug, camera: view.camera };
      view.dispose();
      viewRef.current = null;
    };
  }, []);

  // In the game: is the project's car the one standing there? Asked now and then, as it changes outside our hands.
  useEffect(() => {
    if (!gameApi()?.car) return;
    void lookForCar();
    const asking = setInterval(() => void lookForCar(), 1500);
    const off = followProject();
    return () => {
      clearInterval(asking);
      off();
    };
  }, []);

  // The game's own picture: the page goes see-through here and the game's camera follows this view.
  useEffect(() => {
    const view = viewRef.current;
    const canvas = canvasRef.current;
    const look = gameApi()?.look;
    if (!inWorld || !view || !canvas || !look) return;
    const restore = seeThrough(canvas);
    let next: Parameters<typeof look>[0] = null;
    let sending = false;
    let last = '';
    const send = async () => {
      if (sending) return;
      sending = true;
      // One at a time, always the newest: the game answers slower than the pointer moves.
      while (next) {
        const now = next;
        next = null;
        await look(now).catch(() => undefined);
      }
      sending = false;
    };
    view.throughGame((l) => {
      const want = { ...l, ...fades() };
      const text = JSON.stringify(want);
      if (text === last) return;
      last = text;
      next = want;
      void send();
    });
    return () => {
      restore();
      view.throughGame(null);
      next = null;
      void look(null).catch(() => undefined);
    };
  }, [inWorld]);

  return (
    <div ref={hostRef} className={styles.host} data-testid="viewport" data-gl-state="software" tabIndex={0}>
      <canvas ref={canvasRef} className={styles.canvas} />
      {children}
      <div className={styles.views} role="toolbar" aria-label="Look from">
        {VIEWS.map((v) => (
          <Button key={v.label} size="sm" variant="ghost" title={v.title} onClick={() => viewRef.current?.lookFrom(v.yaw, v.pitch)} data-testid={`view-${v.label.toLowerCase()}`}>
            {v.label}
          </Button>
        ))}
      </div>
      {gameApi()?.look && (
        <div className={styles.live} role="toolbar" aria-label="The car in the game">
          <Button size="sm" variant={live.real ? 'primary' : 'ghost'} aria-pressed={live.real} title="The game’s own picture: your real car, with the structure on top" onClick={() => live.setReal(true)} data-testid="view-game">
            Game
          </Button>
          <Button size="sm" variant={live.real ? 'ghost' : 'primary'} aria-pressed={!live.real} title="The model drawn here, without the game’s world" onClick={() => live.setReal(false)} data-testid="view-drawn">
            Drawn
          </Button>
          {(hasMeshes || hasNodes) && (
            <>
              <Button size="sm" icon={RefreshCw} variant={stale || !live.here ? 'primary' : 'ghost'} disabled={live.busy || (live.here && !stale)} title="Put your changes on the car in the game" onClick={() => void applyToCar()} data-testid="live-apply">
                {live.busy ? 'Updating…' : live.here ? (stale ? 'Apply' : 'Up to date') : 'Put it in the game'}
              </Button>
              <Toggle label="Update as I change" checked={live.auto} onChange={live.setAuto} />
            </>
          )}
        </div>
      )}
      {!hasMeshes && (
        <button type="button" className={styles.pill} onClick={() => void startImport()} data-testid="viewport-import">
          <FileInput size={iconSize('size-icon-sm')} aria-hidden />
          Import a model to begin
        </button>
      )}
    </div>
  );
}
