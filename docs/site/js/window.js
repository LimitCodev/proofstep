// Second scene: one floating window with real captures. It turns around, changes sides and shows each result.
import { $, $$, mix, page, ramp, show } from './lib.js';
const win = $('#find .win'), shots = $$('#find .shot'), says = $$('#find .say'), giant = $('#find .giant'), stage = $('#find .stage');
// Each step: when it comes in, when it leaves, the side of the text, and the mood of the page.
const STEPS = [[.17, .23, .33, .37], [.38, .43, .55, .59], [.60, .65, .74, .78], [.79, .84, .94, .99]];
const MOOD = [0, .75, -1, -.4];

export function draw(t, p) {
  const wide = innerWidth > 960, come = ramp(p, .02, .2), out = ramp(p, .95, 1);
  show(giant, p, -.06, .03, .1, .17);
  // Side goes from 1 (window on the right) to -1 (window on the left), and changes between steps.
  const side = 1 - 2 * ramp(p, .34, .42) + 2 * ramp(p, .56, .64) - 2 * ramp(p, .75, .83);
  const turn = page.still ? 0 : mix(-200, 0, come) - side * 13 * come, x = wide ? side * Math.min(innerWidth * .15, 270) * ramp(p, .1, .2) : 0;
  const idle = page.still ? 0 : Math.sin(t * .7);
  win.style.transform = `translate3d(${x}px, ${mix(wide ? 120 : 60, 0, come) + idle * 6 - out * 160}px, 0) scale(${mix(.5, 1, come) - out * .12}) rotateX(${4 + idle * 1.5}deg) rotateY(${turn + idle * 1.5}deg)`;
  win.style.opacity = ramp(p, -.02, .05) * (1 - out);
  win.style.setProperty('--shine', `${((p * 5) % 1) * 200 - 50}%`);
  shots.forEach((s, i) => {
    const [a, , , d] = STEPS[i], next = STEPS[i + 1]?.[0] ?? 2;
    s.style.opacity = i ? ramp(p, a - .02, a + .02) : 1;
    // Long captures move up so that the answer comes into view.
    const img = s.firstElementChild, extra = Math.max(0, img.offsetHeight - s.offsetHeight);
    img.style.transform = `translate3d(0, ${-extra * ramp(p, a + .03, Math.min(d, next) - .05)}px, 0)`;
  });
  STEPS.forEach((s, i) => {
    const v = show(says[i], p, ...s);
    if (v > .3 && MOOD[i]) page.wish = MOOD[i] * v;
  });
  stage.style.setProperty('--done', ramp(p, .17, .95));
}
