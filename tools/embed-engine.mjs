// Embeds the engine twice: Wasm as base64, and an asm.js build of the same binary as fallback.
//   node tools/embed-engine.mjs            build in the fixed container and write both files
//   node tools/embed-engine.mjs --check    fail if the Rust sources changed since the files were written (fast, no Rust)
//   node tools/embed-engine.mjs --verify   build again and fail unless the committed files are byte for byte the same
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const OUT = { wasm: 'src/engine/wasm-bytes.js', asm: 'src/engine/asm.js' };
const [mode] = process.argv.slice(2);

const files = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : [join(d, e.name)]));
const h = createHash('sha256');
for (const f of ['engine/Cargo.toml', 'engine/Cargo.lock', 'engine/rust-toolchain.toml', ...files('engine/src').sort()]) h.update(f + '\0').update(readFileSync(f)).update('\0');
const source = h.digest('hex');

if (mode === '--check') {
  const ok = readFileSync(OUT.wasm, 'utf8').includes(source);
  console.log(ok ? 'engine artifacts match engine/' : 'STALE: run npm run engine');
  process.exit(ok ? 0 : 1);
}

const run = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'] });
run('bash', ['tools/build-wasm.sh']);
const WASM = 'engine/target/repro/engine.wasm';
const bytes = readFileSync(WASM);
const tmp = mkdtempSync(join(tmpdir(), 'proofstep-'));
try {
  // wasm2js (binaryen 132) aborts on unaligned stores, which both Rust and -O3 produce, so align them first.
  const FLAGS = ['--enable-bulk-memory', '--enable-nontrapping-float-to-int', '--enable-sign-ext', '--enable-mutable-globals'];
  const [a, b, js] = ['a.wasm', 'b.wasm', 'asm.js'].map((f) => join(tmp, f));
  const bin = (name) => join('node_modules', '.bin', name);
  run(bin('wasm-opt'), [WASM, ...FLAGS, '-O3', '-o', a]);
  run(bin('wasm-opt'), [a, ...FLAGS, '--alignment-lowering', '-o', b]);
  run(bin('wasm2js'), [b, ...FLAGS, '-O3', '-o', js]);
  const made = {
    wasm: `// GENERATED from engine/ - do not edit\nexport const SOURCE = '${source}';\nexport default '${bytes.toString('base64')}';\n`,
    asm: readFileSync(js, 'utf8'),
  };
  if (mode === '--verify') {
    const bad = Object.keys(OUT).filter((k) => readFileSync(OUT[k], 'utf8') !== made[k]);
    console.log(bad.length ? `DIFFERENT from engine/: ${bad.map((k) => OUT[k]).join(', ')}` : 'committed artifacts are exactly what engine/ builds');
    process.exitCode = bad.length ? 1 : 0;
  } else {
    for (const k of Object.keys(OUT)) writeFileSync(OUT[k], made[k]);
    console.log(`engine ${source.slice(0, 12)}: wasm ${bytes.length} B, asm.js ${made.asm.length} B`);
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }
