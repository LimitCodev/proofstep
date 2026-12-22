// Small helpers for scenes that follow the scroll. A scene gets p, from 0 to 1.
export const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a, b, t) => a + (b - a) * t;
/** Smooth change from 0 to 1 while p goes from a to b. */
export const ramp = (p, a, b) => { const t = clamp((p - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Every band comes in between a and b, and leaves between c and d. */
export const band = (p, a, b, c, d) => ramp(p, a, b) * (1 - ramp(p, c, d));
/** Page state that scenes share. mood: -1 is proven (green), 1 is broken (coral). */
export const page = { mood: 0, wish: 0, y: 0, vh: innerHeight, still: matchMedia('(prefers-reduced-motion: reduce)').matches, paused: false };
export const top = (el) => { let y = 0; for (let e = el; e; e = e.offsetParent) y += e.offsetTop; return y; };
/** Shows a text block: it rises when it comes in and keeps rising when it leaves. */
export function show(el, p, a, b, c, d) {
  const come = ramp(p, a, b), go = ramp(p, c, d), v = come * (1 - go);
  el.style.opacity = v; el.style.visibility = v < .02 ? 'hidden' : 'visible';
  el.style.transform = `translate3d(0, ${(1 - come) * 70 - go * 70}px, 0)`;
  return v;
}
