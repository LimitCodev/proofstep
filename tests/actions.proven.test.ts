// tests/actions.proven.test.ts - a false `proven` is the worst bug.
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { rules, text, escalate, verify, optimize, comment, hook, made, tempting } from './helpers/tools';

test('scope, actor and connections outside the rule are never proven', () => {
  const reason = (a: unknown, b: unknown) => { const v = verify(text(a), text(b)); return v.reason ?? v.verdict; };
  assert.equal(reason(escalate, { ...escalate, projects: [] }), 'SCOPE_CHANGED');
  assert.equal(reason(escalate, { ...escalate, actor: { type: 'ACCOUNT_ID', value: 'someone-else' } }), 'SCOPE_CHANGED');
  const api = (id: string) => ({ rule: escalate, connections: [{ id }] });
  assert.equal(reason(api('a'), { rule: escalate, connections: [{ type: 'b' }] }), 'SCOPE_CHANGED'); assert.equal(reason(api('a'), escalate), 'SCOPE_CHANGED');
  assert.equal(reason(api('a'), api('b')), 'SCOPE_CHANGED');
  assert.equal(reason(api('a'), api('a')), 'proven'); assert.equal(reason({ cloud: true, rules: [escalate] }, escalate), 'proven');
});
test('a real URL is not the literal text ~hidden:1~, and hidden marks are not mixed up', () => {
  const a = '~hidden:1~', b = '~hidden:2~';
  for (const [x, y] of [
    [made(hook('2', 'https://real.example/x')), made(hook('2', a))],
    [made(hook('2', b), hook('3', a)), made(hook('2', a), hook('3', b))],
    [made(comment({ comment: 'Bearer abc123xyz' })), made(comment({ comment: `Bearer ${a}` }))],
  ] as const) {
    assert.equal(verify(text(x), text(x)).verdict, 'proven');
    const v = verify(text(x), text(y)); assert.equal(v.verdict, 'refuted');
    assert.ok(!text(v).includes('~hidden:')); assert.notDeepEqual(v.counterexample!.before, v.counterexample!.after);
  }
});
test('numbers that JSON.parse rounds', () => {
  const [a, b] = ['9007199254740993', '9007199254740992'].map((n) => text(made(comment(0))).replace('"value":0', `"value":${n}`)) as [string, string];
  assert.equal(verify(a, b).reason, 'UNSUPPORTED_VALUE'); const o = optimize(a); assert.deepEqual([o.changed, o.rule], [false, a]);
});

test('text that only differs where it is hidden or cut still reads as different', () => {
  const v = verify(text(made(comment({ comment: 'x'.repeat(900) + 'a' }))), text(made(comment({ comment: 'x'.repeat(900) + 'b' }))));
  assert.equal(v.verdict, 'refuted'); assert.notDeepEqual(v.counterexample!.before, v.counterexample!.after); assert.ok(text(v).length < 3_000);
  const w = verify(text(made(comment({ comment: 'a' }))), text(made(comment({ comment: 'a\u200b' }))));
  assert.ok(text(w.counterexample).includes('u{200b}'));
});
test('wrapper keys that look harmless still count', () => {
  const api = (name: string) => text({ rule: escalate, name });
  assert.equal(verify(api('a'), api('b')).reason, 'SCOPE_CHANGED');
  assert.equal(verify(api('a'), api('a')).verdict, 'proven');
});
test('curly quotes from a chat box: a difference is told, nothing is proven, and quotes that belong to a text stay', () => {
  const curly = (x: unknown) => { let open = false; return text(x).replace(/"/g, () => ((open = !open) ? '\u201c' : '\u201d')); };
  assert.equal(verify(curly(tempting.original), curly(tempting.rewrite)).verdict, 'refuted');
  const same = verify(curly(tempting.original), curly(tempting.fixed));
  assert.equal(same.verdict, 'unknown'); assert.equal(same.certificate, undefined); assert.equal(optimize(curly(escalate)).changed, false);
  assert.notEqual(verify(curly(made(comment('hi'))), curly(made(comment('hi\u201d,\u201cid\u201d:\u201cx')))).verdict, 'proven');
  assert.notEqual(verify(text(made(comment('a \u201cb\u201d'))), text(made(comment('a "b"')))).verdict, 'proven');
});
