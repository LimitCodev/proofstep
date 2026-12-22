// The example at the top: one rule, one check that you can move. It runs a new incident whose priority is Medium.
const STEPS = { set: 'Set priority to Highest', check: 'Only if priority is Highest', mail: 'Email on-call' };
let order = ['set', 'check', 'mail'];
const list = document.querySelector('.demo ol'), out = document.querySelector('.demo output');

function run() {
  let priority = 'Medium', stopped = false, sent = false;
  const seen = order.map((id) => {
    if (stopped) return ['off', 'Never runs'];
    if (id === 'set') { priority = 'Highest'; return ['ran', 'Priority is now Highest']; }
    if (id === 'mail') { sent = true; return ['ran', 'Email sent']; }
    stopped = priority !== 'Highest';
    return stopped ? ['stop', `It is ${priority}, so the rule stops`] : ['ran', 'It is, so go on'];
  });
  return { seen, sent, priority };
}
function move(by) {
  const i = order.indexOf('check'), j = i + by;
  [order[i], order[j]] = [order[j], order[i]];
  draw();
  const same = list.querySelector(`[data-by="${by}"]`);
  (same.disabled ? list.querySelector('.move button:not(:disabled)') : same).focus();
}
function draw() {
  const { seen, sent, priority } = run(), at = order.indexOf('check');
  list.replaceChildren(...order.map((id, i) => {
    const li = document.createElement('li'), name = document.createElement('span'), what = document.createElement('small');
    li.className = seen[i][0]; name.textContent = STEPS[id]; what.textContent = seen[i][1];
    name.append(document.createElement('br'), what); li.append(name);
    if (id === 'check') {
      const box = document.createElement('div'); box.className = 'move';
      for (const [by, text] of [[-1, 'Up'], [1, 'Down']]) {
        const b = document.createElement('button');
        b.className = 'btn'; b.type = 'button'; b.textContent = text; b.dataset.by = by; b.ariaLabel = `Move the check ${text.toLowerCase()}`;
        b.disabled = at + by < 0 || at + by >= order.length; b.onclick = () => move(by); box.append(b);
      }
      li.append(box);
    }
    return li;
  }));
  // With the check last nothing depends on it: the email still goes out in this run and in every other one.
  out.className = sent ? '' : 'bad';
  const title = document.createElement('b');
  title.textContent = sent ? 'Same result' : 'Not the same';
  out.replaceChildren(title, sent ? 'The priority is set and the email is sent, as in the original.' : `A new incident with priority ${priority}: the original sends the email. This version does nothing.`);
}
draw();

// Background: staircases, like the logo, with a run that travels along each one.
const svg = document.querySelector('#stairs'), W = 1440, H = 760;
svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
for (let i = 0; i < 7; i++) {
  let y = 200 + i * 130, d = `M-20 ${y}`;
  for (let x = -20, k = i; x < W; k++) { x += [70, 110, 150][k % 3]; y -= [22, 34, 28][(k * 2 + i) % 3]; d += `H${x}V${y}`; }
  for (const c of ['', 'p']) {
    const p = document.createElementNS(svg.namespaceURI, 'path');
    p.setAttribute('d', d); p.setAttribute('pathLength', 100); p.setAttribute('class', c); p.style.animationDelay = `${-i * 3.1}s`; svg.append(p);
  }
}

// The video loads only when somebody asks for it, so nothing goes to YouTube before.
document.querySelector('.video button').onclick = (e) => {
  const f = document.createElement('iframe');
  Object.assign(f, { className: 'video', title: 'ProofStep in two minutes', allow: 'autoplay; fullscreen; encrypted-media', referrerPolicy: 'strict-origin-when-cross-origin', src: 'https://www.youtube-nocookie.com/embed/c241mUM2kbA?autoplay=1' });
  e.target.closest('.video').replaceWith(f); f.focus();
};
