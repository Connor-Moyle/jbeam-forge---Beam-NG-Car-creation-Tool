import { Color, type Material, type MeshStandardMaterial } from 'three';
import { aeroTriangles, structureData } from './structureOverlay';
import { PREVIEW_ANGLES, PREVIEW_BACKDROPS, type StudioOptions } from './studio';
import { coarseSoup, dragInView, drawPainted, frameBox, lensOf, MAX_PITCH, paint, pickBeam, pickMesh, pickNode, project, projectAll, rayOf, soupOf, type Lens, type P3, type Painted, type SoftCamera, type SoftItem, type Soup } from './softScene';
import { lookOfLens, throughWindow, windowFit, type GameLook } from './engineView';
import { partAero } from '@shared/aero/aero';
import { beamKey } from '@shared/structure/edit';
import { triKey } from '@shared/jbeam/workbench';
import { DEFAULT_SETTINGS } from '@shared/settings-schema';
import { triggerCorners } from '@shared/triggers/schema';
import { projectStore } from '@renderer/app/stores/project';
import { allMeshes, useSceneStore } from '@renderer/app/stores/scene';
import { useSettingsStore } from '@renderer/app/stores/settings';
import { useUiStore } from '@renderer/app/stores/ui';
import { reportError } from '@renderer/diagnostics/globalHandlers';
import type { ImportedMesh } from '@renderer/import/normalize';
import { slotsOf } from '@renderer/materials/seed';
import { currentTaxonomy } from '@renderer/parts/taxonomy';
import type { LiveFrame } from '@renderer/sim/simSession';
import { useEditStore } from '@renderer/structure/editStore';
import { useTriggerUi } from '@renderer/triggers/commands';
import { resolveToken } from '@renderer/ui/tokens';

/**
 * What SoftViewport shows: the open project's meshes, structure and selection, drawn by softScene on
 * a 2D canvas. A coarse copy while the camera moves, the full model a slice at a time once it rests.
 */

/** After this long without moving, the full model is drawn. */
const SETTLE_MS = 180;
/** How long to draw before letting the rest of the page have a turn. */
const SLICE_MS = 14;

type Rgba = [number, number, number, number];
type Lines = ReturnType<typeof structureData>;

/** Never quite black: a black shape would swallow its own shading. */
const lift = (v: number) => 0.08 + v * 0.92;

/** What a three material looks like without its textures. */
export function lookOf(m: Material | undefined): Rgba {
  const std = m as MeshStandardMaterial | undefined;
  const c = std?.color ? new Color().copy(std.color).convertLinearToSRGB() : new Color(0.6, 0.62, 0.65);
  // A textured material is white underneath.
  if (std?.map && c.r > 0.95 && c.g > 0.95 && c.b > 0.95) c.setRGB(0.66, 0.68, 0.71);
  return [lift(c.r), lift(c.g), lift(c.b), m?.transparent ? Math.max(0.15, Math.min(1, m.opacity)) : 1];
}

interface Ink {
  style: string;
  list: number[];
}

const toScreen = (v: number) => Math.round(255 * Math.min(1, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
const styleAt = (c: Float32Array, i: number) => `rgb(${toScreen(c[i]!)},${toScreen(c[i + 1]!)},${toScreen(c[i + 2]!)})`; // token-lint-ignore: the structure colours, already from tokens

/** Things by colour: entry i's colour starts at i × stride. */
function inksOf(colors: Float32Array, stride: number): Ink[] {
  const by = new Map<number, Ink>();
  for (let i = 0; i * stride < colors.length; i++) {
    const c = i * stride;
    const id = Math.round(colors[c]! * 255) * 65536 + Math.round(colors[c + 1]! * 255) * 256 + Math.round(colors[c + 2]! * 255);
    const ink = by.get(id);
    if (ink) ink.list.push(i);
    else by.set(id, { style: styleAt(colors, c), list: [i] });
  }
  return [...by.values()];
}

export class SoftView {
  camera: SoftCamera = { target: [0, 0, 0.5], yaw: 35, pitch: 20, distance: 7, fov: 45 };
  /** The selection box being dragged, in canvas pixels. */
  box: [number, number, number, number] | null = null;
  fps = 0;
  /** Set while the game's own picture is the view: told where its camera goes. Nothing but what lies over the car is drawn then. */
  private world: ((look: GameLook) => void) | null = null;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly soups = new WeakMap<object, { full: Soup; coarse: Soup | null }>();
  private readonly backdrop = document.createElement('canvas');
  private readonly kept = new Map<string, { key: unknown[]; items: SoftItem[] }>();
  private structure: Lines | null = null;
  private structureKey: unknown[] = [];
  private sim: LiveFrame | null = null;
  private raf = 0;
  private settle: ReturnType<typeof setTimeout> | undefined;
  private job: { painted: Painted; at: number } | null = null;
  /** The finished full drawing still fits the camera. */
  private finished = false;
  private moving = false;
  private disposed = false;
  /** Canvas pixels per page pixel (Settings → render scale). */
  private ratio = 1;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly host: HTMLElement,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('There is no 2D canvas here either, so the model cannot be drawn.');
    this.ctx = ctx;
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.settle);
    clearTimeout(this.preparing);
  }

  private settings() {
    return useSettingsStore.getState().settings ?? DEFAULT_SETTINGS;
  }

  lens(): Lens {
    const own = lensOf(this.camera, this.canvas.width, this.canvas.height);
    return this.world ? throughWindow(own, this.camera, this.fit()) : own;
  }

  private fit() {
    return windowFit(this.canvas, this.canvas.getBoundingClientRect(), window.innerWidth, window.innerHeight);
  }

  /** Show the game's own picture (null: the drawn model again). */
  throughGame(look: ((look: GameLook) => void) | null): void {
    this.world = look;
    this.redraw();
  }

  resize(): void {
    const s = Math.max(0.5, Math.min(2, this.settings().renderScale));
    const w = Math.max(1, Math.round(this.host.clientWidth * s));
    const h = Math.max(1, Math.round(this.host.clientHeight * s));
    this.ratio = s;
    if (w === this.canvas.width && h === this.canvas.height) return;
    this.canvas.width = w;
    this.canvas.height = h;
    this.redraw();
  }

  /** The camera moved: coarse now, the full model once it rests. */
  private moved(): void {
    this.moving = true;
    clearTimeout(this.settle);
    this.settle = setTimeout(() => {
      this.moving = false;
      this.redraw();
    }, SETTLE_MS);
    this.redraw();
  }

  redraw(): void {
    this.finished = false;
    this.job = null;
    this.request();
  }

  /** Only what lies over the model changed (nodes, the selection box): the drawn model is kept. */
  overlay(): void {
    this.request();
  }

  private request(): void {
    if (this.raf || this.disposed) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      try {
        this.tick();
      } catch (err) {
        reportError('software viewport', err);
      }
    });
  }

  private soup(m: ImportedMesh, coarse: boolean): Soup {
    let s = this.soups.get(m.geometry);
    if (!s) this.soups.set(m.geometry, (s = { full: soupOf(m.geometry), coarse: null }));
    if (!coarse) return s.full;
    return (s.coarse ??= coarseSoup(s.full));
  }

  private preparing: ReturnType<typeof setTimeout> | undefined;

  /** Make the lighter copies before they're needed, one mesh at a time, so the first turn of the view doesn't wait for them. */
  private prepare(): void {
    clearTimeout(this.preparing);
    if (this.disposed || this.moving) return;
    const next = allMeshes(useSceneStore.getState().sources).find((m) => !this.soups.get(m.geometry)?.coarse);
    if (!next) return;
    this.soup(next, true);
    this.preparing = setTimeout(() => this.prepare(), 4);
  }

  /** Each material slot of a mesh as the project colours it. */
  private looks(m: ImportedMesh): Rgba[] {
    const doc = projectStore.getState().doc;
    const ids = doc ? slotsOf(doc, m.key) : undefined;
    return (Array.isArray(m.material) ? m.material : [m.material]).map((mat, i) => {
      const look = lookOf(mat);
      const layer = ids?.[i] ? doc?.materials.find((d) => d.id === ids[i])?.layers[0] : undefined;
      if (!layer || layer.maps.baseColorMap) return look;
      const c = new Color(layer.baseColor[0], layer.baseColor[1], layer.baseColor[2]).convertLinearToSRGB();
      return [lift(c.r), lift(c.g), lift(c.b), Math.min(look[3], Math.max(0.15, layer.baseColor[3]))];
    });
  }

  /** The meshes in view, with the selection tinted and what's out of focus see-through. */
  private meshes(coarse: boolean): SoftItem[] {
    const scene = useSceneStore.getState();
    const doc = projectStore.getState().doc;
    const view = useUiStore.getState().view;
    if (!view.mesh) return [];
    const ghost = this.settings().focusGhostOpacity;
    const key = [scene.sources, scene.hidden, scene.selection, scene.focus, doc?.materials, doc?.materialSlots, view.xray, ghost];
    const name = coarse ? 'coarse' : 'full';
    const had = this.kept.get(name);
    if (had && key.every((x, i) => x === had.key[i])) return had.items;
    const focus = scene.focus ? new Set(scene.focus.meshKeys) : null;
    const selected = new Set(scene.selection);
    const accent = new Color(resolveToken('accent') || undefined).convertLinearToSRGB();
    const items = allMeshes(scene.sources)
      .filter((m) => !scene.hidden[m.key])
      .map((m) => {
        const alpha = view.xray || (focus && !focus.has(m.key)) ? ghost : 1;
        const colors = this.looks(m).map(([r, g, b, a]): Rgba => (selected.has(m.key) ? [r * 0.35 + accent.r * 0.65, g * 0.35 + accent.g * 0.65, b * 0.35 + accent.b * 0.65, Math.max(a, 0.6) * alpha] : [r, g, b, a * alpha]));
        return { key: m.key, soup: this.soup(m, coarse), colors };
      });
    this.kept.set(name, { key, items });
    return items;
  }

  private lines(): Lines | null {
    const doc = projectStore.getState().doc;
    const aero = useUiStore.getState().view.aero;
    const preview = useEditStore.getState().preview;
    const focus = useSceneStore.getState().focus;
    if (!doc?.nodes.length) return null;
    const key = [doc.nodes, doc.beams, doc.parts, doc.hydros, doc.tris, doc.proxy, focus, preview, aero];
    if (this.structure && key.every((x, i) => x === this.structureKey[i])) return this.structure;
    this.structureKey = key;
    const only = focus?.partId ? new Set(focus.parts) : undefined;
    this.structure = structureData(doc, (id) => currentTaxonomy().entry(id), only, preview);
    if (aero) {
      const a = aeroTriangles(
        doc,
        (partId) => {
          const part = doc.parts.find((p) => p.id === partId);
          return part ? partAero(part.taxonomyId, doc.proxy.parts[partId]) : null;
        },
        only,
      );
      this.structure.aeroPositions = a.positions;
      this.structure.aeroColors = a.colors;
    }
    return this.structure;
  }

  private tick(): void {
    const t0 = performance.now();
    const { width, height } = this.canvas;
    const lens = this.lens();
    if (this.world && !this.sim) {
      this.world(lookOfLens(lens, this.fit()));
      this.ctx.globalAlpha = 1;
      this.ctx.clearRect(0, 0, width, height);
      const picked = new Set(useSceneStore.getState().selection);
      if (picked.size) {
        this.ctx.save();
        const items = this.meshes(true).filter((m) => picked.has(m.key));
        drawPainted(this.ctx, paint(items.map((m) => ({ ...m, colors: m.colors.map(([r, g, b]): Rgba => [r, g, b, 0.45]) })), lens, width, height));
        this.ctx.restore();
      }
      this.over(this.ctx, lens);
      return;
    }
    if (!this.finished) {
      if (this.moving || this.sim) {
        this.background(this.ctx, width, height, lens);
        // In Test Mode the structure is what moves: the model would only hide it.
        if (!this.sim) drawPainted(this.ctx, paint(this.meshes(true), lens, width, height));
        this.over(this.ctx, lens);
        this.fps = Math.round(1000 / Math.max(1, performance.now() - t0));
        return;
      }
      // At rest: the full model, a slice at a time behind what is on screen, then swapped in whole.
      const back = this.backdrop.getContext('2d')!;
      if (!this.job) {
        this.backdrop.width = width;
        this.backdrop.height = height;
        this.background(back, width, height, lens);
        this.job = { painted: paint(this.meshes(false), lens, width, height), at: 0 };
        this.request();
        return;
      }
      this.job.at = drawPainted(back, this.job.painted, this.job.at, () => performance.now() - t0 > SLICE_MS);
      if (this.job.at < this.job.painted.count) {
        this.request();
        return;
      }
      this.job = null;
      this.finished = true;
      this.prepare();
    }
    this.ctx.drawImage(this.backdrop, 0, 0);
    this.over(this.ctx, lens);
  }

  // ---------------------------------------------------------------- drawing

  private background(ctx: CanvasRenderingContext2D, w: number, h: number, lens: Lens): void {
    const s = this.settings();
    const plain = { black: '#000000', grey: '#808080', light: '#e6e6e6' }; // token-lint-ignore: the plain backdrops the setting offers
    ctx.globalAlpha = 1;
    ctx.fillStyle = s.viewportBackground === 'theme' ? resolveToken('bg-0') : plain[s.viewportBackground];
    ctx.fillRect(0, 0, w, h);
    if (!s.showGrid) return;
    ctx.strokeStyle = resolveToken('border-1');
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = -5; i <= 5; i++) {
      this.segment(ctx, lens, [i, -5, 0], [i, 5, 0]);
      this.segment(ctx, lens, [-5, i, 0], [5, i, 0]);
    }
    ctx.stroke();
  }

  private segment(ctx: CanvasRenderingContext2D, lens: Lens, a: P3, b: P3): void {
    const p = project(lens, a);
    const q = project(lens, b);
    if (!p || !q) return;
    ctx.moveTo(p[0], p[1]);
    ctx.lineTo(q[0], q[1]);
  }

  private face(ctx: CanvasRenderingContext2D, lens: Lens, corners: readonly P3[]): void {
    const at = corners.map((c) => project(lens, c));
    if (at.some((p) => !p)) return;
    ctx.beginPath();
    at.forEach((p, i) => (i ? ctx.lineTo(p![0], p![1]) : ctx.moveTo(p![0], p![1])));
    ctx.fill();
  }

  private dot(ctx: CanvasRenderingContext2D, lens: Lens, p: P3, grow = 1): void {
    const at = project(lens, p);
    if (!at) return;
    const mm = this.settings().nodeSizeMm || 12;
    const r = Math.max(1.5, Math.min(14, (lens.scale * mm) / 1000 / at[2])) * grow;
    ctx.fillRect(at[0] - r, at[1] - r, r * 2, r * 2);
  }

  /** Everything over the model: the structure or the running test, what's picked, triggers, the selection box. */
  private over(ctx: CanvasRenderingContext2D, lens: Lens): void {
    const view = useUiStore.getState().view;
    const editing = useEditStore.getState().active;
    if (this.sim) this.drawSim(ctx, lens, this.sim);
    else if (view.structure || editing || view.aero) {
      const s = this.lines();
      if (s) this.drawStructure(ctx, lens, s, view.structure || editing);
    }
    if (editing) this.drawPicked(ctx, lens);
    const triggers = useTriggerUi.getState();
    for (const t of triggers.visible ? (projectStore.getState().doc?.triggers ?? []) : []) {
      ctx.strokeStyle = resolveToken(t.id === triggers.selected ? 'accent' : 'warning');
      ctx.lineWidth = 2;
      ctx.beginPath();
      const c = triggerCorners(t) as readonly P3[];
      for (const [i, j] of BOX_EDGES) this.segment(ctx, lens, c[i]!, c[j]!);
      ctx.stroke();
    }
    if (this.box) {
      const [a, b, c, d] = this.box;
      ctx.strokeStyle = resolveToken('accent');
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b));
    }
  }

  private drawStructure(ctx: CanvasRenderingContext2D, lens: Lens, s: Lines, beams: boolean): void {
    if (s.aeroPositions && s.aeroColors) {
      ctx.globalAlpha = 0.55;
      const a = s.aeroPositions;
      for (let i = 0; i + 8 < a.length; i += 9) {
        ctx.fillStyle = styleAt(s.aeroColors, i);
        this.face(ctx, lens, [0, 3, 6].map((k): P3 => [a[i + k]!, a[i + k + 1]!, a[i + k + 2]!]));
      }
      ctx.globalAlpha = 1;
    }
    if (!beams) return;
    // Points first, then one path per colour: a few strokes instead of thousands.
    const at = this.inks(s);
    const beamXy = projectAll(lens, s.beamPositions);
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = 1;
    for (const { style, list } of at.beams) {
      ctx.strokeStyle = style;
      ctx.beginPath();
      for (const i of list) {
        const p = i * 6;
        if (!(beamXy[p + 2]! > 0 && beamXy[p + 5]! > 0)) continue;
        ctx.moveTo(beamXy[p]!, beamXy[p + 1]!);
        ctx.lineTo(beamXy[p + 3]!, beamXy[p + 4]!);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // Nodes come back when the view rests: as dots on thousands of lines they cost more than they show while it turns.
    if (this.moving) return;
    const nodeXy = projectAll(lens, s.nodePositions);
    const size = (lens.scale * (this.settings().nodeSizeMm || 12)) / 1000;
    for (const { style, list } of at.nodes) {
      ctx.fillStyle = style;
      ctx.beginPath();
      for (const i of list) {
        const d = nodeXy[i * 3 + 2]!;
        if (!(d > 0)) continue;
        const r = Math.max(1.5, Math.min(14, size / d));
        ctx.rect(nodeXy[i * 3]! - r, nodeXy[i * 3 + 1]! - r, r * 2, r * 2);
      }
      ctx.fill();
    }
  }

  private inked: { of: Lines; beams: Ink[]; nodes: Ink[] } | null = null;

  /** Which beams and nodes share each colour, worked out once per structure. */
  private inks(s: Lines): { beams: Ink[]; nodes: Ink[] } {
    if (this.inked?.of !== s) this.inked = { of: s, beams: inksOf(s.beamColors, 6), nodes: inksOf(s.nodeColors, 3) };
    return this.inked;
  }

  private drawPicked(ctx: CanvasRenderingContext2D, lens: Lens): void {
    const doc = projectStore.getState().doc;
    const edit = useEditStore.getState();
    if (!doc || !(edit.nodes.length || edit.beams.length || edit.tris.length)) return;
    const pos = new Map(doc.nodes.map((n) => [n.id, (edit.preview?.get(n.id) ?? n.pos) as P3] as const));
    ctx.strokeStyle = resolveToken('accent');
    ctx.fillStyle = resolveToken('accent');
    if (edit.tris.length) {
      const want = new Set(edit.tris);
      ctx.globalAlpha = 0.4;
      for (const t of doc.tris) {
        const at = want.has(triKey(t.ids)) ? t.ids.flatMap((id) => pos.get(id) ?? []) : [];
        if (at.length === 9) this.face(ctx, lens, [0, 3, 6].map((k): P3 => [at[k]!, at[k + 1]!, at[k + 2]!]));
      }
      ctx.globalAlpha = 1;
    }
    if (edit.beams.length) {
      const want = new Set(edit.beams);
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (const b of doc.beams) {
        const a = pos.get(b.id1);
        const c = pos.get(b.id2);
        if (a && c && want.has(beamKey(b.id1, b.id2))) this.segment(ctx, lens, a, c);
      }
      ctx.stroke();
    }
    for (const id of edit.nodes) {
      const p = pos.get(id);
      if (p) this.dot(ctx, lens, p, 1.8);
    }
  }

  setSim(frame: LiveFrame | null): void {
    const was = !!this.sim;
    this.sim = frame;
    if (frame || was) this.redraw();
  }

  /** Test Mode: beams by how near breaking they are, broken ones gone. */
  private drawSim(ctx: CanvasRenderingContext2D, lens: Lens, f: LiveFrame): void {
    const bands = [resolveToken('success'), resolveToken('warning'), resolveToken('danger')];
    const lists: number[][] = [[], [], []];
    for (let i = 0; i < f.model.beamA.length; i++) {
      const s = f.stress[i] ?? 0;
      if (s >= 0) lists[s > 0.8 ? 2 : s > 0.4 ? 1 : 0]!.push(i);
    }
    ctx.lineWidth = 1;
    lists.forEach((list, k) => {
      ctx.strokeStyle = bands[k]!;
      ctx.beginPath();
      for (const i of list) this.segment(ctx, lens, simNode(f, f.model.beamA[i]!), simNode(f, f.model.beamB[i]!));
      ctx.stroke();
    });
  }

  /** The node of the running test under the pointer, to pull it around. */
  simNodeAt(x: number, y: number): { node: number; pos: P3; depth: number } | null {
    const f = this.sim;
    if (!f) return null;
    const lens = this.lens();
    const id = pickNode(f.model.nodeIds.map((_, i) => ({ id: String(i), pos: simNode(f, i) })), lens, x, y, 24);
    if (id === null) return null;
    const pos = simNode(f, Number(id));
    return { node: Number(id), pos, depth: project(lens, pos)?.[2] ?? 1 };
  }

  // ---------------------------------------------------------------- camera

  private bounds(keys?: ReadonlySet<string> | null): [P3, P3] | null {
    const boxes = allMeshes(useSceneStore.getState().sources).flatMap((m) => {
      if (keys && !keys.has(m.key)) return [];
      const s = this.soup(m, false);
      return s.count ? [s.min, s.max] : [];
    });
    const points = boxes.length ? boxes : (projectStore.getState().doc?.nodes ?? []).map((n): P3 => n.pos);
    return points.length ? boxOf(points) : null;
  }

  frame(keys: readonly string[] = [], box?: readonly [P3, P3]): void {
    const b = box ?? this.bounds(keys.length ? new Set(keys) : null);
    this.camera = { ...this.camera, fov: this.settings().cameraFov };
    if (b) this.camera = frameBox(this.camera, b[0], b[1], this.canvas.width / Math.max(1, this.canvas.height));
    this.redraw();
  }

  framePoints(points: readonly P3[]): void {
    if (!points.length) return;
    const [lo, hi] = boxOf(points);
    const room = 0.15;
    this.frame([], [[lo[0] - room, lo[1] - room, lo[2] - room], [hi[0] + room, hi[1] + room, hi[2] + room]]);
  }

  lookFrom(yaw: number, pitch: number): void {
    this.camera = { ...this.camera, yaw, pitch };
    this.frame();
  }

  orbit(dx: number, dy: number): void {
    const s = this.settings();
    const k = 0.3 * s.orbitSpeed * (s.invertOrbit ? -1 : 1);
    this.camera = { ...this.camera, yaw: this.camera.yaw - dx * k, pitch: Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.camera.pitch + dy * k)) };
    this.moved();
  }

  pan(dx: number, dy: number): void {
    const d = dragInView(this.lens(), dx * this.ratio, dy * this.ratio, this.camera.distance * this.settings().panSpeed);
    const t = this.camera.target;
    this.camera = { ...this.camera, target: [t[0] - d[0], t[1] - d[1], t[2] - d[2]] };
    this.moved();
  }

  zoom(delta: number, x: number, y: number): void {
    const s = this.settings();
    const k = Math.exp(Math.max(-240, Math.min(240, delta)) * 0.0015 * s.zoomSpeed * (s.invertZoom ? -1 : 1));
    const distance = Math.max(0.05, Math.min(200, this.camera.distance * k));
    let target = this.camera.target;
    if (s.zoomToCursor) {
      // What is under the pointer stays under it.
      const l = this.lens();
      const d = dragInView(l, x - this.canvas.width / 2, y - this.canvas.height / 2, this.camera.distance - distance);
      target = [target[0] + d[0], target[1] + d[1], target[2] + d[2]];
    }
    this.camera = { ...this.camera, distance, target };
    this.moved();
  }

  // ---------------------------------------------------------------- picking

  pick(x: number, y: number): ReturnType<typeof pickMesh> {
    const l = this.lens();
    return pickMesh(this.meshes(false), l.eye, rayOf(l, x, y));
  }

  nodes(): { id: string; pos: P3 }[] {
    const focus = useSceneStore.getState().focus;
    const only = focus?.partId ? new Set(focus.parts) : null;
    return (projectStore.getState().doc?.nodes ?? []).filter((n) => !only || only.has(n.partId));
  }

  structureAt(x: number, y: number): { node: string | null; beam: string | null } {
    const l = this.lens();
    const nodes = this.nodes();
    const node = pickNode(nodes, l, x, y);
    if (node) return { node, beam: null };
    const pos = new Map(nodes.map((n) => [n.id, n.pos]));
    const beams = (projectStore.getState().doc?.beams ?? []).flatMap((b) => {
      const a = pos.get(b.id1);
      const c = pos.get(b.id2);
      return a && c ? [{ a, b: c, key: beamKey(b.id1, b.id2) }] : [];
    });
    return { node: null, beam: pickBeam(beams, l, x, y)?.key ?? null };
  }

  nodesInBox(): string[] {
    if (!this.box) return [];
    const [a, b, c, d] = this.box;
    const l = this.lens();
    return this.nodes().flatMap((n) => {
      const p = project(l, n.pos);
      return p && p[0] >= Math.min(a, c) && p[0] <= Math.max(a, c) && p[1] >= Math.min(b, d) && p[1] <= Math.max(b, d) ? [n.id] : [];
    });
  }

  // ---------------------------------------------------------------- pictures

  /** The whole model as a JPEG, without selection or structure: project thumbnails and vehicle-selector pictures. */
  picture(width: number, height: number, camera: SoftCamera, backdrop: readonly [string, string] | null, quality = 0.85): string | null {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d');
    const items = allMeshes(useSceneStore.getState().sources).map((m) => ({ key: m.key, soup: this.soup(m, false), colors: this.looks(m) }));
    if (!ctx || !items.length) return null;
    const lens = lensOf(camera, width, height);
    if (backdrop) {
      const g = ctx.createLinearGradient(0, 0, 0, height);
      g.addColorStop(0, backdrop[0]);
      g.addColorStop(0.62, backdrop[0]);
      g.addColorStop(1, backdrop[1]);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);
    } else this.background(ctx, width, height, lens);
    drawPainted(ctx, paint(items, lens, width, height));
    return c.toDataURL('image/jpeg', quality);
  }

  capture(width: number, height: number): string | null {
    return this.picture(width, height, this.camera, null);
  }

  studio(o: StudioOptions): string | null {
    const angle = PREVIEW_ANGLES.find((a) => a.value === o.angle) ?? PREVIEW_ANGLES[0];
    const back = PREVIEW_BACKDROPS[o.backdrop];
    const b = this.bounds();
    if (!b) return null;
    const camera = frameBox({ ...this.camera, yaw: angle.yaw, pitch: angle.pitch, fov: 28 }, b[0], b[1], o.width / o.height);
    return this.picture(o.width, o.height, camera, [back.top, back.bottom], o.quality ?? 0.9);
  }
}

/** A trigger box's edges: its corners are numbered by side (one bit per axis), so an edge changes one bit. */
const BOX_EDGES = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [1, 2, 4].flatMap((bit) => (i & bit ? [] : [[i, i | bit] as const])));

const simNode = (f: LiveFrame, n: number): P3 => [f.positions[n * 3]!, f.positions[n * 3 + 1]!, f.positions[n * 3 + 2]!];

function boxOf(points: readonly P3[]): [P3, P3] {
  const lo: [number, number, number] = [Infinity, Infinity, Infinity];
  const hi: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const p of points)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k]!, p[k]!);
      hi[k] = Math.max(hi[k]!, p[k]!);
    }
  return [lo, hi];
}
