// Writes docs/call-map.md: which file uses which file, and which names it takes from it.
//   node tools/call-map.mjs            write the map
//   node tools/call-map.mjs --check    fail if the map is out of date or files use each other in a circle
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rustUses, scriptUses } from './file-uses.mjs';

const MAP = 'docs/call-map.md';
const FOLDERS = ['static/app/src', 'src', 'shared', 'engine/src'];
const GENERATED = ['src/engine/asm.js', 'src/engine/wasm-bytes.js'];
/** Circles that wait to be undone. This list may only shrink: an entry that is not needed fails too. */
const PENDING_CYCLES = [
  'engine/src/exec.rs, engine/src/rewrite.rs, engine/src/verify.rs',
  'static/app/src/App.tsx, static/app/src/Results.tsx, static/app/src/Rule.tsx',
];

const folderOf = (file) => FOLDERS.find((d) => file.startsWith(`${d}/`));

/** Map of file -> (used file -> names), in alphabetical order so that the same code always gives the same text. */
export function readUses(root) {
  const tracked = execFileSync('git', ['ls-files', '-z', ...FOLDERS], { cwd: root, encoding: 'utf8' }).split('\0');
  const files = tracked.filter((f) => /\.(tsx?|css|rs)$/.test(f) && existsSync(join(root, f))).sort();
  return new Map(files.map((f) => {
    const text = readFileSync(join(root, f), 'utf8');
    const found = f.endsWith('.rs') ? rustUses(root, f, text) : f.endsWith('.css') ? [] : scriptUses(root, f, text);
    const uses = new Map();
    for (const [target, name] of found) if (target !== f) uses.set(target, (uses.get(target) ?? new Set()).add(name));
    return [f, new Map([...uses].sort(([a], [b]) => (a < b ? -1 : 1)))];
  }));
}

/** Groups of files that reach each other, each as one line of text. */
export function cycles(uses) {
  const reach = (from) => {
    const seen = new Set(), next = [from];
    for (let f = next.pop(); f; f = next.pop()) for (const t of uses.get(f)?.keys() ?? []) if (!seen.has(t)) { seen.add(t); next.push(t); }
    return seen;
  };
  const all = new Map([...uses.keys()].map((f) => [f, reach(f)]));
  const groups = [...all].filter(([f, to]) => to.has(f)).map(([f, to]) => [...to].filter((t) => all.get(t)?.has(f)).sort().join(', '));
  return [...new Set(groups)];
}

export function render(uses) {
  const out = ['# Call map', '', 'Which file uses which file, and the names it takes from it. Written by `node tools/call-map.mjs`: do not edit.'];
  for (const folder of FOLDERS) {
    out.push('', `## ${folder}`, '');
    const short = (f) => (folderOf(f) === folder ? f.slice(folder.length + 1) : f);
    for (const [file, used] of uses) {
      if (folderOf(file) !== folder) continue;
      out.push(`- **${short(file)}**${used.size ? '' : ' uses no other file'}`);
      for (const [target, names] of used) out.push(`  - \`${short(target)}\`: ${[...names].sort().join(', ')}`);
    }
  }
  return `${out.join('\n')}\n\nGenerated code is not read: ${GENERATED.map((f) => `\`${f}\``).join(' and ')}.\n`;
}

export function mapProblems(root, pending) {
  const uses = readUses(root), found = cycles(uses), file = join(root, MAP);
  return [
    ...found.filter((c) => !pending.includes(c)).map((c) => `files that use each other in a circle: ${c}`),
    ...pending.filter((c) => !found.includes(c)).map((c) => `no longer a circle, remove it from tools/call-map.mjs: ${c}`),
    ...(existsSync(file) && readFileSync(file, 'utf8') === render(uses) ? [] : [`${MAP} is out of date. Run: node tools/call-map.mjs`]),
  ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] !== '--check') writeFileSync(MAP, render(readUses(process.cwd())));
  const problems = mapProblems(process.cwd(), PENDING_CYCLES);
  console.log(problems.join('\n') || 'call map: up to date, no new circle');
  process.exitCode = problems.length ? 1 : 0;
}
