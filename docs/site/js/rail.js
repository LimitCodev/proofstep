// The scroll guide: a staircase on the right, one step for each part of the page, and a light that walks down with you.
import { $, $$, clamp, page, top } from './lib.js';
const rail = $('.rail'), links = $$('.rail a'), dot = $('.rail i'), line = $('.rail path'), menu = $$('header nav a[href^="#"]');
const parts = links.map((a) => $(a.hash)), STEP = 44, WIDE = 7;
let tops = [];
export function size() {
  tops = parts.map(top); tops.push(document.documentElement.scrollHeight - innerHeight);
  line.setAttribute('d', links.map((_, i) => `${i ? 'H' : 'M'}${8 + i * WIDE + (i ? 0 : 0)}${i ? 'V' : ' '}${i * STEP + 22}`).join(''));
}
export function draw() {
  const y = page.y + page.vh * .35; let i = tops.findLastIndex((t) => y >= t); i = clamp(i, 0, links.length - 1);
  const end = tops[i + 1] ?? tops[i] + 1, f = clamp((y - tops[i]) / Math.max(1, end - tops[i])), last = i === links.length - 1;
  const go = last ? 0 : f, down = clamp((go - .5) / .5), over = clamp(go / .5);
  dot.style.transform = `translate3d(${8 + (i + over) * WIDE}px, ${(i + down) * STEP + 22}px, 0)`;
  links.forEach((a, k) => k === i ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'));
  menu.forEach((a) => a.classList.toggle('on', a.hash === links[i].hash));
  rail.classList.toggle('ready', page.y > page.vh * .5);
}
