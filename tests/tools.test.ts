// tests/tools.test.ts - the controls on the code itself
import { test, type TestContext } from 'node:test'; import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { dirname, join } from 'node:path';
import { sizeProblems } from '../tools/check-size.mjs';

/** A git repository with these files, deleted after the test. */
function repo(t: TestContext, files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'proofstep-tools-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) { mkdirSync(dirname(join(root, name)), { recursive: true }); writeFileSync(join(root, name), text); }
  execFileSync('git', ['init', '-q'], { cwd: root }); execFileSync('git', ['add', '.'], { cwd: root });
  return root;
}

test('a file of 101 lines fails, and so does an exception nobody needs', (t) => {
  const root = repo(t, { 'src/long.ts': '//\n'.repeat(101), 'src/full.ts': '//\n'.repeat(100), 'notes.md': '\n'.repeat(500) });
  assert.deepEqual(sizeProblems(root, {}), ['src/long.ts: 101 lines, the limit is 100. Split it.']);
  assert.deepEqual(sizeProblems(root, { 'src/long.ts': 'reason' }), []);
  assert.equal(sizeProblems(root, { 'src/long.ts': 'reason', 'src/full.ts': 'reason' }).length, 1);
});
