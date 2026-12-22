// tests/actions.output.test.ts - what goes back to the language model.
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import type { ActionError } from '../shared/tool-contracts';
import { optimizeRule } from '../src/index';
import { rules, text, verify, optimize, node, comment, hook, made } from './helpers/tools';

// ---------- output ----------
test('optimize_rule keeps the wrapper and every key it does not touch', () => {
  for (const r of rules) for (const [file, get] of [[r, (x: any) => x], [{ cloud: true, rules: [r] }, (x: any) => x.rules[0]], [{ rule: r, connections: [{ id: 'c' }] }, (x: any) => x.rule]] as const) {
    const o = optimize(text(file)), out = JSON.parse(o.rule);
    assert.deepEqual(Object.keys(out), Object.keys(file)); assert.equal(verify(text(file), o.rule).verdict, 'proven', String(r.name));
    const { trigger: _t, components: _c, ...a } = r; const { trigger: _u, components: _d, ...b } = get(out); assert.deepEqual(b, a);
    assert.equal(o.changed, r !== rules[7]); assert.equal('certificate' in o, o.changed);
  }
});
test('a real secret comes back intact in the rule and nowhere else', () => {
  const url = 'https://hooks.slack.com/services/T0/B0/abc123', jql = (id: string, v: string) => node(id, 'CONDITION', 'jira.jql.condition', v);
  const r = text(made(jql('2', 'project = A'), jql('3', 'labels = x'), hook('4', url)));
  const { rule, ...rest } = optimize(r); assert.equal(rest.changed, true); assert.ok(rule.includes(url)); assert.ok(!text(rest).includes('hooks.slack'));
  const v = verify(text(made(hook('4', url))), text(made(hook('4', 'https://evil.example/?q=1'))));
  assert.equal(v.verdict, 'refuted'); assert.ok(!/https:|evil|~hidden/.test(text(v)));
});
test('a link with a secret inside is hidden whole', () => {
  const v = verify(text(made(comment({ comment: 'go to https://e.example/?token=canary123&a=1 now' }))), text(made(comment({ comment: 'b' }))));
  assert.match(v.counterexample!.before[0]!, /go to \[link 1\] now/);
});
test('the agent and the skill name buttons that exist', async () => {
  const { check } = await import('../static/app/src/copy/check'), { results } = await import('../static/app/src/copy/results');
  const { start } = await import('../static/app/src/copy/start');
  for (const f of ['resources/agent/prompt.txt', 'skills/proofstep/SKILL.md'])
    for (const button of [start.check, check.editJson, results.prepare]) assert.ok(readFileSync(f, 'utf8').includes(button), `${f}: ${button}`);
});
test('no answer passes 100 KB', () => {
  const wide = text(made(comment({ comment: '漢'.repeat(50_000) })));
  assert.equal((optimizeRule({ rule: wide }) as ActionError).error, 'TOO_LARGE');
  assert.equal(verify(wide, wide).verdict, 'proven');
  const many = (v: string) => text(made(...Array.from({ length: 400 }, (_, i) => ({ ...comment({ comment: v }), id: `${i + 10}` }))));
  const out = verify(many('a'), many('b')); assert.equal(out.verdict, 'refuted'); assert.ok(Buffer.byteLength(text(out)) < 100_000);
});

test('a header value never comes back in a counterexample', () => {
  const call = (id: string, value: string) => node(id, 'ACTION', 'acme.request', { headers: [{ name: 'X-Signature', value }] });
  const v = verify(text(made(call('2', 'k3y-canary'))), text(made(call('2', 'other-canary'))));
  const long = verify(text(made(call('2', 'canary '.repeat(900)))), text(made(call('2', 'x'))));
  for (const r of [v, long]) { assert.equal(r.verdict, 'refuted'); assert.ok(!text(r).includes('canary'), text(r)); }
});
test('a long hostile text does not hold the function', () => {
  const start = performance.now();
  for (const c of ['a', 'a.', 'token', 'x:/']) verify(text(made(comment(c.repeat(55_000 / c.length)))), text(made(comment('b'))));
  assert.ok(performance.now() - start < 3000, `${performance.now() - start} ms`);
});
