import type { Lens, P3, SoftCamera } from './softScene';

/**
 * The game's own picture as the 3D view (inside BeamNG): the viewport is see-through, the game's
 * camera looks at the real car the way the viewport's camera would, and only nodes, beams and the
 * selection are drawn here, on top. The game's camera fills its whole window while the viewport is
 * a part of it, so the lens is the window's, and the camera steps sideways until what it looks at
 * is in the middle of the viewport.
 */

/** The viewport's place in the game's window, in canvas pixels. */
export interface WindowFit {
  /** The canvas. */
  width: number;
  height: number;
  /** The middle of the window, and its height. */
  cx: number;
  cy: number;
  windowHeight: number;
}

export function windowFit(canvas: { width: number; height: number }, box: { left: number; top: number; width: number }, windowWidth: number, windowHeight: number): WindowFit {
  const k = canvas.width / Math.max(1, box.width);
  return { width: canvas.width, height: canvas.height, cx: (windowWidth / 2 - box.left) * k, cy: (windowHeight / 2 - box.top) * k, windowHeight: windowHeight * k };
}

/** The same view through the game's camera: what was in the middle of the viewport still is, at the same size. */
export function throughWindow(l: Lens, c: SoftCamera, fit: WindowFit): Lens {
  const k = c.distance / l.scale;
  const ox = (fit.width / 2 - fit.cx) * k;
  const oy = (fit.height / 2 - fit.cy) * k;
  return { ...l, cx: fit.cx, cy: fit.cy, eye: [0, 1, 2].map((i) => l.eye[i]! - l.right[i]! * ox + l.up[i]! * oy) as unknown as P3 };
}

/** The game's camera, in the car's own space. */
export interface GameLook {
  eye: P3;
  forward: P3;
  up: P3;
  /** Upright angle of view of the whole window, degrees. */
  fov: number;
}

export function lookOfLens(l: Lens, fit: WindowFit): GameLook {
  return { eye: l.eye, forward: l.forward, up: l.up, fov: (Math.atan(fit.windowHeight / 2 / l.scale) * 360) / Math.PI };
}

/**
 * Let the game show through an element: everything it sits in loses its background. What else is in
 * there and had none of its own (a toolbar on its panel's colour) is given the one it stood on.
 * Returns how to put it all back.
 */
export function seeThrough(el: HTMLElement): () => void {
  const undo: (() => void)[] = [];
  const paint = (e: HTMLElement, value: string) => {
    const was = e.style.getPropertyValue('background');
    const how = e.style.getPropertyPriority('background');
    e.style.setProperty('background', value, 'important');
    undo.push(() => (was ? e.style.setProperty('background', was, how) : e.style.removeProperty('background')));
  };
  const clear = (c: string) => c === 'transparent' || /,\s*0\)$/.test(c);
  let stood = '';
  for (let e: HTMLElement | null = el, from: HTMLElement | null = null; e; from = e, e = e.parentElement) {
    const color = getComputedStyle(e).backgroundColor;
    if (!clear(color)) {
      stood = color;
      paint(e, 'transparent');
    }
    if (!from || !stood) continue;
    for (const other of [...e.children]) {
      if (other === from || !(other instanceof HTMLElement)) continue;
      const s = getComputedStyle(other);
      if (clear(s.backgroundColor) && s.position !== 'absolute' && s.position !== 'fixed' && s.display !== 'none' && s.display !== 'contents') paint(other, stood);
    }
  }
  return () => {
    for (const u of undo.reverse()) u();
  };
}
