// First scene: a rule as a 3D staircase. While you scroll, the check moves up one step and the run stops there.
import { $, $$, clamp, mix, page, ramp, show } from './lib.js';
const root = $('.stairs'), slabs = $$('.slab', root), ball = $('.ball', root), texts = $$('#top .say'), hint = $('.hint');
const place = (k) => [k * 92 - 138, k * 86 - 129, k * 54 - 81];
const RX = -23, RY = -31, H = 62, LAP = 5.2, BORN = performance.now();
let lit = [0, 0, 0, 0];

/** Where the ball is at step s (0 to 3, fractions between steps): it jumps from one step to the next. */
function on(s) {
  const a = place(Math.floor(s)), b = place(Math.min(3, Math.ceil(s))), f = s % 1, hop = Math.sin(f * Math.PI) * 46;
  return a.map((v, i) => mix(v, b[i], f) - (i === 1 ? hop : 0));
}
export function draw(t, p) {
  const swap = ramp(p, .3, .52), broken = p > .41, wait = 1 - ramp(Math.abs(p - .41), .07, .13), leave = ramp(p, .93, 1);
  const age = page.still ? 9 : (performance.now() - BORN) / 1000;
  // One lap of the run. It walks the four steps, or it stops at the check.
  const lap = page.still ? .9 : (t % LAP) / LAP, stop = broken ? 1 : 3;
  const walk = clamp(lap * 5.2 - .5, 0, stop), s = Math.floor(walk) + ramp(walk % 1, .35, 1);
  const alive = ramp(lap, 0, .08) * (1 - ramp(lap, .9, .99)) * (1 - wait) * ramp(age, 1.3, 1.8), refused = broken && s >= 1 ? ramp(lap, .32, .42) : 0;
  const order = [0, 1 + swap, 2 - swap, 3];
  slabs.forEach((el, i) => {
    const k = order[i], [x, y, z] = place(k), arc = Math.sin(swap * Math.PI), slot = Math.round(k);
    const side = i === 2 ? arc * 190 : i === 1 ? arc * -90 : 0, fall = 1 - ramp(age, .15 + i * .16, .85 + i * .16);
    el.style.transform = `translate3d(${x + side}px, ${y - fall * 420 + leave * (i + 1) * 130}px, ${z + (i === 2 ? arc * 60 : 0)}px)`;
    el.style.opacity = (1 - fall) * (1 - leave);
    const want = alive * (s >= slot - .12 ? 1 : 0); lit[i] += (want - lit[i]) * .14;
    el.style.setProperty('--lit', lit[i].toFixed(3));
    el.style.setProperty('--bad', (i === 2 && broken ? Math.max(refused * alive, .35 * ramp(p, .52, .6)) : 0).toFixed(3));
    el.style.setProperty('--off', (broken && slot > 1 ? ramp(p, .52, .62) * .55 : 0).toFixed(3));
  });
  const [x, y, z] = on(s), shake = refused ? Math.sin(lap * 260) * 5 * (1 - ramp(lap, .4, .48)) * refused : 0;
  ball.style.transform = `translate3d(${x + shake + 92}px, ${y - H / 2 - 21}px, ${z}px) rotateY(${-RY}deg) rotateX(${-RX}deg) translateZ(70px)`;
  ball.style.opacity = alive * (1 - leave); ball.classList.toggle('bad', refused > .5);
  const sway = page.still ? 0 : Math.sin(t * .5) * 3;
  root.style.transform = `translate3d(0, ${page.still ? 0 : Math.sin(t * .8) * 7}px, 0) rotateX(${RX + p * 5}deg) rotateY(${RY + sway + ramp(p, .25, .6) * 9 - leave * 40}deg)`;
  show(texts[0], p, -.2, -.1, .2, .3); show(texts[1], p, .3, .38, .52, .6); show(texts[2], p, .62, .72, .9, .99);
  hint.style.opacity = 1 - ramp(p, .01, .06);
  if (p > .45 && p < 1) page.wish = Math.max(page.wish, ramp(p, .54, .68) * (1 - leave * .5));
}
