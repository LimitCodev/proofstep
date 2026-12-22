// tests/cli.test.ts - the command that CI and coding agents run. A pass must mean proven.
import { test, type TestContext } from 'node:test'; import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { main } from '../cli/main'; import { cell } from '../cli/report';
import { comment, made, node, rules, tempting, text } from './helpers/tools';

/** Writes both files, runs the command, and reads its JSON answer. */
function run(t: TestContext, before: unknown, after: unknown, ...flags: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'proofstep-cli-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const files = [before, after].map((x, i) => { const f = join(dir, `${i}.json`); writeFileSync(f, typeof x === 'string' ? x : text(x)); return f; });
  const r = main(['check', ...files, '--json', ...flags]);
  return { code: r.code, err: r.err, md: main(['check', ...files]).out, status: r.out ? (JSON.parse(r.out).rules as { status: string }[]).map((x) => x.status) : [] };
}
const all = { cloud: true, rules }, but = (i: number, change: object) => ({ ...all, rules: rules.map((r, j) => (i === j ? { ...r, ...change } : r)) });

test('proven passes, a difference fails with its case', (t) => {
  assert.equal(run(t, all, all).code, 0); assert.equal(run(t, tempting.original, tempting.fixed).code, 0);
  const bad = run(t, tempting.original, tempting.rewrite);
  assert.equal(bad.code, 1); assert.match(bad.md, /Not the same \| When .*Nothing happens/);
  assert.equal(run(t, tempting.original, tempting.rewrite, '--allow-different').code, 0);
});
test('added, removed, turned on and reordered rules', (t) => {
  assert.deepEqual([run(t, all, { ...all, rules: [...rules].reverse() }).code], [0]);
  const gone = run(t, all, { ...all, rules: rules.slice(1) }); assert.equal(gone.code, 1); assert.equal(gone.status[0], 'removed');
  const extra = run(t, { ...all, rules: rules.slice(1) }, all); assert.equal(extra.code, 1); assert.equal(extra.status.at(-1), 'added');
  assert.equal(run(t, but(0, { state: 'ENABLED' }), but(0, { state: 'DISABLED' })).status[0], 'switched');
});
test('"we can\'t tell" always fails, also with --allow-different', (t) => {
  const odd = made(node('7', 'FUTURE_STEP', 'future.step', {}), comment('hi'));
  assert.deepEqual([run(t, odd, odd).code, run(t, odd, odd, '--allow-different').code], [2, 2]);
  assert.equal(run(t, all, but(0, { actor: { type: 'x', value: 'someone' } })).code, 2);
  const big = (n: string) => text(made(comment('hi'))).replace('"hi"', n);
  assert.equal(run(t, big('12345678901234567890'), big('12345678901234567891')).code, 2);
});
test('input that is not whole or has two readings is refused', (t) => {
  for (const x of ['{"rules": [', '[]', '{"rules": [{}]}', `{"cloud":1,"cloud":2,"rules":${text(rules)}}`]) { const r = run(t, all, x); assert.equal(r.code, 2, x); assert.ok(r.err); }
  const none = run(t, { rules: [] }, { rules: [] }); assert.deepEqual([none.code, none.status], [2, []]); assert.match(none.err!, /nothing was checked/);
  assert.equal(JSON.parse(main(['check', tmpdir(), tmpdir(), '--json']).out).exit_code, 2); // an agent can always read the answer
  for (const args of [[], ['check', 'a'], ['check', '/no/such', '/no/such'], ['check', 'a', 'b', '--force']]) assert.equal(main(args).code, 2);
});
test('rule text can not write into the pull request, and secrets stay out', (t) => {
  assert.deepEqual([run(t, { rules: [] }, all).code, run(t, { rules: [] }, all).status[0]], [1, 'added']); // a new file is not a pass
  assert.ok(!/:\/\/\w|www\.\w/.test(cell('see https://evil.example or www.evil.example')));
  const x = '<img src=x> | [a](https://evil.example) @team', secret = 'ghp_abcdefghijklmnopqrstuvwxyz0123';
  assert.ok(!/(^|[^\\])[<|[]/.test(cell(x))); assert.ok(!cell(x).includes('@team'));
  const r = run(t, made(comment(secret)), { ...made(comment('bye')), name: x });
  assert.equal(r.code, 1); assert.ok(!r.md.includes(secret) && !r.md.includes('https://evil'));
});
