// tests/tools.test.ts - the two controls on the code itself: file size and call map
import { test, type TestContext } from 'node:test'; import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { dirname, join } from 'node:path';
import { mapProblems, readUses, render } from '../tools/call-map.mjs';
import { sizeProblems } from '../tools/check-size.mjs';

/** A git repository with these files, deleted after the test. */
function repo(t: TestContext, files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'proofstep-tools-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) { mkdirSync(dirname(join(root, name)), { recursive: true }); writeFileSync(join(root, name), text); }
  execFileSync('git', ['init', '-q'], { cwd: root }); execFileSync('git', ['add', '.'], { cwd: root });
  return root;
}
const writeMap = (root: string) => { mkdirSync(join(root, 'docs'), { recursive: true }); writeFileSync(join(root, 'docs/call-map.md'), render(readUses(root))); };

test('a file of 101 lines fails, and so does an exception nobody needs', (t) => {
  const root = repo(t, { 'src/long.ts': '//\n'.repeat(101), 'src/full.ts': '//\n'.repeat(100), 'notes.md': '\n'.repeat(500) });
  assert.deepEqual(sizeProblems(root, {}), ['src/long.ts: 101 lines, the limit is 100. Split it.']);
  assert.deepEqual(sizeProblems(root, { 'src/long.ts': 'reason' }), []);
  assert.equal(sizeProblems(root, { 'src/long.ts': 'reason', 'src/full.ts': 'reason' }).length, 1);
});
test('two files that use each other fail, also when it is only a type, unless they are listed', (t) => {
  const root = repo(t, { 'src/a.ts': "import type { B } from './b';\nexport type A = B;\n", 'src/b.ts': "import { type A } from './a';\nexport type B = A;\n" });
  writeMap(root);
  assert.deepEqual(mapProblems(root, []), ['files that use each other in a circle: src/a.ts, src/b.ts']);
  assert.deepEqual(mapProblems(root, ['src/a.ts, src/b.ts']), []);
  assert.equal(mapProblems(root, ['src/a.ts, src/b.ts', 'src/c.ts, src/d.ts']).length, 1);
});
test('Rust files that use each other fail, in a use or in the code', (t) => {
  const root = repo(t, { 'engine/src/a.rs': 'use crate::{b::{self, two}, c::*};\n', 'engine/src/b/mod.rs': 'pub fn two() { crate::a::one() }\n', 'engine/src/c.rs': '// crate::a\n' });
  writeMap(root);
  assert.deepEqual(mapProblems(root, []), ['files that use each other in a circle: engine/src/a.rs, engine/src/b/mod.rs']);
  assert.deepEqual([...readUses(root).get('engine/src/a.rs')!].map(([f, n]) => [f, [...n]]), [['engine/src/b/mod.rs', ['(the module)', 'two']], ['engine/src/c.rs', ['(everything)']]]);
});
test('a map that is missing or out of date fails', (t) => {
  const root = repo(t, { 'src/a.ts': "import { b } from './b';\nexport const a = b;\n", 'src/b.ts': 'export const b = 1, c = 2;\n' });
  const stale = ['docs/call-map.md is out of date. Run: node tools/call-map.mjs'];
  assert.deepEqual(mapProblems(root, []), stale);
  writeMap(root);
  assert.deepEqual(mapProblems(root, []), []);
  writeFileSync(join(root, 'src/a.ts'), "import { b, c } from './b';\nexport const a = b + c;\n");
  assert.deepEqual(mapProblems(root, []), stale);
});
