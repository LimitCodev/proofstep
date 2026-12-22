// Embeds the engine twice: Wasm as base64 and an asm.js fallback. Run: node tools/embed-engine.mjs
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const WASM = 'engine/target/wasm32-unknown-unknown/release/engine.wasm';
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });

// Hash of the Rust sources, so CI can tell when the committed artifacts are stale (compiled bytes vary by machine).
const files = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : [join(d, e.name)]));
const h = createHash('sha256');
for (const f of ['engine/Cargo.toml', 'engine/Cargo.lock', ...files('engine/src').sort()]) h.update(f + '\0').update(readFileSync(f)).update('\0');
const source = h.digest('hex');

if (process.argv.includes('--check')) {
  const ok = readFileSync('src/engine/wasm-bytes.js', 'utf8').includes(source);
  console.log(ok ? 'engine artifacts match engine/' : 'STALE: run node tools/embed-engine.mjs'); process.exit(ok ? 0 : 1);
}
run('cargo', ['build', '--release', '--locked', '--target', 'wasm32-unknown-unknown', '--manifest-path', 'engine/Cargo.toml']);
const bytes = readFileSync(WASM);
writeFileSync('src/engine/wasm-bytes.js', `// GENERATED from engine/ - do not edit\nexport const SOURCE = '${source}';\nexport default '${bytes.toString('base64')}';\n`);
// wasm2js (binaryen 132) aborts on unaligned stores (Rust and -O3 both produce them), so align them first. Without this: "Assertion failed: curr->align".
const FLAGS = ['--enable-bulk-memory', '--enable-nontrapping-float-to-int', '--enable-sign-ext', '--enable-mutable-globals'];
const [A, B] = ['engine/target/a.wasm', 'engine/target/b.wasm'];
run('npx', ['wasm-opt', WASM, ...FLAGS, '-O3', '-o', A]);
run('npx', ['wasm-opt', A, ...FLAGS, '--alignment-lowering', '-o', B]);
run('npx', ['wasm2js', B, ...FLAGS, '-O3', '-o', 'src/engine/asm.js']);
console.log(`engine ${source.slice(0, 12)}: wasm ${bytes.length} B, asm.js ${readFileSync('src/engine/asm.js').length} B`);
