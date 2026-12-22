// tests/adapt.test.ts - the real engine through engine-loader, adapt and envelope, as the app uses them
import { test } from 'node:test'; import { strict as assert } from 'node:assert';
import { analyzeOne, explain, verify, version } from '../src/adapt';
import { pair } from '../shared/same';
import { toLogic, type RuleJson } from '../shared/envelope';
const node = (id: string, component: string, type: string, value: unknown, more = {}) => ({ id, component, type, schemaVersion: 1, value, children: [], conditions: [], ...more }) as RuleJson['trigger'];
const jql = (id: string, v: string) => node(id, 'CONDITION', 'jira.jql.condition', v);
const hook = (id: string, url: string) => node(id, 'ACTION', 'jira.issue.outgoing.webhook', { url });
const rule = (...components: RuleJson['components']): RuleJson => ({ id: 1, name: 'r', projects: [{ projectId: '1' }], canOtherRuleTrigger: false,
  trigger: node('t', 'TRIGGER', 'jira.issue.event.trigger:created', {}), components });
const check = (a: RuleJson, b: RuleJson) => { const p = pair(a, b); return p.stop ?? verify(p.before, p.after, { budget: 100_000 }); };

test('optimized rule: costs, rewrites and proof', () => {
  const r = analyzeOne(5, toLogic(rule(jql('1', 'project = A'), jql('2', 'labels = x'), hook('3', 'u'))));
  assert.equal(r.ref, 5); assert.equal(r.outcome, 'optimized'); assert.equal(r.proof?.verdict, 'proven');
  assert.deepEqual([r.before?.dearest, r.after?.dearest], [{ base: 4, perItem: 0 }, { base: 2, perItem: 0 }]);
  assert.deepEqual(r.rewrites.map((x) => x.id), ['merge-jql', 'lift-condition']); assert.ok(r.logic);
});
test('a hidden URL that changed is refuted, not proven', () => {
  const v = check(rule(hook('3', 'https://a.example')), rule(hook('3', 'https://b.example')));
  assert.equal(v.verdict, 'refuted'); assert.ok(v.verdict === 'refuted' && JSON.stringify(v.witness.before) !== JSON.stringify(v.witness.after));
  assert.equal(check(rule(hook('3', 'https://a.example')), rule(hook('9', 'https://a.example'))).verdict, 'proven');
});
test('unknown reasons', () => {
  const a = rule(hook('3', 'u')); const reason = (b: RuleJson) => { const v = check(a, b); return v.verdict === 'unknown' ? v.reason : v.verdict; };
  assert.equal(reason({ ...a, projects: [] }), 'SCOPE_CHANGED');
  assert.equal(reason({ ...a, trigger: { ...a.trigger, type: 'jira.issue.event.trigger:updated' } }), 'TRIGGER_CHANGED');
  assert.equal(reason(rule({ ...hook('3', 'u'), schemaVersion: 2 })), 'UNSUPPORTED_VALUE');
  const now = (id: string) => rule(node(id, 'ACTION', 'codebarrel.action.log', '{{now}}'));
  const v = check(now('1'), now('2')); assert.ok(v.verdict === 'unknown' && v.reason === 'TIME_DEPENDENT');
});
test('broken input does not throw out of a batch', () => {
  assert.equal(analyzeOne(1, { trigger: null, components: [] } as never).outcome, 'not_analyzed');
  const odd = analyzeOne(2, toLogic(rule(node('9', 'HOLOGRAM', 'x', {})))); assert.equal(odd.outcome, 'not_analyzed'); assert.equal(odd.before, undefined);
  assert.deepEqual(odd.opaque, [{ id: '9', type: 'x' }]); assert.equal(explain(toLogic(rule(node('9', 'HOLOGRAM', 'x', {})))).cost, null);
  assert.equal(version().pricingModel, '2026-11-05');
});
