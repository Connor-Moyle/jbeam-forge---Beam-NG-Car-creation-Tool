/**
 * Flash effects (effects.css): play a one-shot animation class on an element, restarting it if it is
 * already running. With Flash effects or Animations off the class still goes on, at zero duration.
 */
export function flash(el: Element | null | undefined, cls: 'jf-flash' | 'jf-flash-success' | 'jf-enter' = 'jf-flash'): void {
  if (!el) return;
  el.classList.remove(cls);
  // Reading layout restarts the animation when the class goes back on.
  void (el as HTMLElement).offsetWidth;
  el.classList.add(cls);
  const done = () => {
    el.classList.remove(cls);
    el.removeEventListener('animationend', done);
  };
  el.addEventListener('animationend', done);
}

/** After the next frame, when a rebuilt layout has its new content in place. */
export function flashSoon(selector: string, cls: Parameters<typeof flash>[1]): void {
  requestAnimationFrame(() => flash(document.querySelector(selector), cls));
}

/** After the next frame: every dock panel but the 3D view eases in (a workspace switch). */
export function flashPanelsSoon(): void {
  requestAnimationFrame(() => {
    for (const el of document.querySelectorAll('[data-testid=dock] [data-panel]:not([data-panel=viewport])')) flash(el, 'jf-enter');
  });
}
