// One loop for the whole page. Scrolling stays native: only the drawings follow it, a little later, so they feel smooth.
import { $, $$, clamp, page, ramp, top } from './lib.js';
import * as sky from './sky.js';
import * as stairs from './stairs.js';
import * as show from './window.js';
import * as rail from './rail.js';
import './demo.js';
import './extras.js';
const root = document.documentElement, scenes = [[$('#top'), stairs], [$('#find'), show]], items = $$('[data-io]'), nums = $$('[data-to]');
let marks = [], places = [], clock = 0, last = 0;

function measure() {
  page.vh = innerHeight; sky.size(); rail.size();
  marks = scenes.map(([el]) => [top(el), el.offsetHeight - page.vh]);
  places = items.map((el) => [top(el), el.offsetHeight]);
}
function flow() {
  const { y, vh } = page;
  items.forEach((el, i) => {
    const [t, h] = places[i], late = (Number(el.dataset.io) || 0) * vh * .05;
    const come = ramp(y + vh, t + late + 20, t + late + vh * .3), go = ramp(y, t + h - vh * .16, t + h + vh * .06);
    el.style.setProperty('--come', page.still ? 1 : come.toFixed(3)); el.style.setProperty('--go', page.still ? 0 : go.toFixed(3));
  });
  nums.forEach((el) => {
    const v = page.still ? 1 : clamp(Number(el.closest('[data-io]').style.getPropertyValue('--come')) / .7);
    el.textContent = Math.round(el.dataset.to * v).toLocaleString('en');
  });
}
function frame(now) {
  requestAnimationFrame(frame);
  const step = Math.min(50, now - last) / 1000; last = now;
  if (!page.paused && !page.still) clock += step;
  const gap = scrollY - page.y; page.y = page.still || Math.abs(gap) < .3 || Math.abs(gap) > page.vh * 4 ? scrollY : page.y + gap * (1 - Math.exp(-step * 9));
  page.wish = 0;
  scenes.forEach(([, s], i) => { const p = (page.y - marks[i][0]) / marks[i][1]; if (p > -.25 && p < 1.2) s.draw(clock, clamp(p, -.2, 1)); });
  page.mood += (page.wish - page.mood) * (1 - Math.exp(-step * 4));
  root.style.setProperty('--bad-mood', Math.max(0, page.mood).toFixed(3)); root.style.setProperty('--good-mood', Math.max(0, -page.mood).toFixed(3));
  flow(); sky.draw(clock); rail.draw(marks);
}
$('.pause').onclick = (e) => {
  page.paused = !page.paused; root.classList.toggle('paused', page.paused);
  e.currentTarget.ariaLabel = page.paused ? 'Play the animations' : 'Pause the animations';
  $$('video').forEach((v) => page.paused ? v.pause() : v.closest('[hidden]') || v.play().catch(() => {}));
};
matchMedia('(prefers-reduced-motion: reduce)').onchange = (e) => { page.still = e.matches; };
root.classList.add('live'); page.y = scrollY;
new ResizeObserver(measure).observe(document.body); addEventListener('resize', measure); measure();
requestAnimationFrame(frame);
