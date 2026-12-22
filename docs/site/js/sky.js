// The background: endless staircases that drift, with a run that walks down each one. It never ends and never jumps.
import { $, mix, page } from './lib.js';
const canvas = $('#sky'), c = canvas.getContext('2d');
let W, H, scale;
const TEAL = [108, 208, 220], CORAL = [255, 138, 102], GREEN = [95, 208, 180];
const layers = [[.35, 150, 84, .10, 1], [.6, 210, 118, .16, 1.3], [1, 300, 168, .22, 1.7]];
const dust = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), z: .2 + Math.random() * .8, f: Math.random() * 6.3 }));

export function size() {
  scale = Math.min(devicePixelRatio, 1.5); W = innerWidth; H = innerHeight;
  canvas.width = W * scale; canvas.height = H * scale;
}
const tint = () => { const m = page.mood, to = m > 0 ? CORAL : GREEN; return TEAL.map((v, i) => Math.round(mix(v, to[i], Math.abs(m)))).join(); };

/** Height of staircase s at x. A stair goes down by h every w. */
const stairs = (n, w, h) => (n + 1) * h;
function layer(t, color, [depth, w, h, alpha, line]) {
  const drift = t * 9 * depth, gap = h * 2.6, slope = h / w;
  c.lineWidth = line;
  const rise = page.y * .12 * depth, rows = Math.ceil((H + W * slope) / gap) + 2;
  const first = Math.floor((rise - W * slope) / gap) - 1;
  const from = Math.floor(-drift / w) - 1, to = from + Math.ceil(W / w) + 2;
  for (let r = first; r < first + rows + 1; r++) {
    const base = r * gap - rise - drift * slope;
    c.beginPath();
    for (let n = from; n <= to; n++) {
      const x = n * w + drift, y = base + stairs(n, w, h) + drift * slope;
      n === from ? c.moveTo(x, y) : c.lineTo(x, y); c.lineTo(x + w, y);
    }
    c.strokeStyle = `rgba(${color},${alpha})`; c.stroke();
    // The run. Its place depends only on time, so it leaves on the right and another one comes in on the left.
    const span = (W / w + 6), at = ((t * .32 * depth + (((r * 7) % 11) + 11) % 11 / 11 * span) % span) - 3 + from + 1;
    const n = Math.floor(at), f = at - n, across = Math.min(1, f / .72), down = Math.max(0, (f - .72) / .28);
    const x = (n + across) * w + drift, y = base + stairs(n, w, h) + drift * slope + down * down * h;
    const g = c.createRadialGradient(x, y, 0, x, y, 26 * depth + 6);
    g.addColorStop(0, `rgba(${color},${.35 + depth * .5})`); g.addColorStop(.18, `rgba(${color},${.28 * depth})`); g.addColorStop(1, `rgba(${color},0)`);
    c.fillStyle = g; c.fillRect(x - 34, y - 34, 68, 68);
  }
}
export function draw(t) {
  c.setTransform(scale, 0, 0, scale, 0, 0); c.clearRect(0, 0, W, H);
  const color = tint();
  for (const l of layers) layer(t, color, l);
  for (const d of dust) {
    const x = ((d.x + t * .004 * d.z) % 1) * W, y = ((((d.y * H - page.y * .2 * d.z + t * 5 * d.z) % H) + H) % H);
    c.fillStyle = `rgba(${color},${(.25 + .25 * Math.sin(t * 1.3 + d.f)) * d.z})`; c.beginPath(); c.arc(x, y, 1.6 * d.z, 0, 7); c.fill();
  }
}
