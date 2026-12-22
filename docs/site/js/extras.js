// The parts that answer a click: the chat, the guides and the video.
import { $, $$, page } from './lib.js';
const ANSWERS = {
  same: ['Not the same.', 'If the priority isn\'t Highest, the original sets it and sends the email. The rewrite does nothing.', 'Don\'t import this version.'],
  safe: ['Three things to look at.', 'High: text written by other people reaches an AI agent. Medium: that agent may act on its own. Medium: nobody is told when the rule fails.', 'No other findings does not mean that the rule is safe.'],
  fewer: ['Yes: from 6 steps to 4.', 'That is "Escalate urgent tickets". The shorter rule is proven to do the same.', 'Import it turned off, then turn off the original.'],
};
const log = $('.chat .log'); let turn = 0;
const wait = (ms) => new Promise((ok) => setTimeout(ok, page.still ? 0 : ms));
function say(kind, ...lines) {
  const el = document.createElement('div'); el.className = `msg ${kind}`;
  lines.forEach((l, i) => { const p = document.createElement(i || kind === 'me' ? 'p' : 'b'); p.textContent = l; el.append(p); });
  log.append(el); return el;
}
async function ask(b) {
  const mine = ++turn; $$('.asks button').forEach((o) => { o.ariaPressed = o === b; });
  log.classList.add('out'); await wait(220); if (mine !== turn) return;
  log.replaceChildren(); log.classList.remove('out'); say('me', b.textContent);
  await wait(450); if (mine !== turn) return;
  const dots = say('bot dots', ''); await wait(1000); if (mine !== turn) return;
  dots.remove(); say('bot', ...ANSWERS[b.dataset.ask]);
}
$$('.asks button').forEach((b) => { b.onclick = () => ask(b); });
new IntersectionObserver(([e], o) => { if (e.isIntersecting) { o.disconnect(); ask($('.asks button')); } }, { threshold: .5 }).observe(log);

const tabs = $$('[role=tab]');
function open(tab) {
  for (const t of tabs) {
    const on = t === tab, panel = document.getElementById(t.getAttribute('aria-controls')), v = $('video', panel);
    t.ariaSelected = on; t.tabIndex = on ? 0 : -1; panel.hidden = !on;
    if (v) { if (on && !page.still && !page.paused) { v.currentTime = 0; v.play().catch(() => {}); } else v.pause(); }
  }
}
tabs.forEach((t, i) => {
  t.onclick = () => open(t);
  t.onkeydown = (e) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!by) return;
    e.preventDefault(); const n = tabs[(i + by + tabs.length) % tabs.length]; open(n); n.focus();
  };
});
// Clips play only while you can see them.
const eye = new IntersectionObserver((es) => es.forEach(({ target: v, isIntersecting: on }) => { on && !page.still && !page.paused ? v.play().catch(() => {}) : v.pause(); }), { threshold: .3 });
$$('video').forEach((v) => eye.observe(v));

// YouTube loads only when somebody asks for it.
$('.film button').onclick = (e) => {
  const f = document.createElement('iframe');
  Object.assign(f, { title: 'ProofStep in two minutes', allow: 'autoplay; fullscreen; encrypted-media', referrerPolicy: 'strict-origin-when-cross-origin', src: 'https://www.youtube-nocookie.com/embed/c241mUM2kbA?autoplay=1' });
  e.currentTarget.replaceWith(f); f.focus();
};
