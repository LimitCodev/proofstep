// tests/envelope.test.ts - node --test envelope.test.ts (in the app the import is '../shared/envelope')
import { test } from 'node:test'; import { strict as assert } from 'node:assert';
import { parseExport, wrap, toLogic, fromLogic, batch, isRule, type RuleJson } from '../shared/envelope';
import { Vault } from '../shared/vault';
import { sameEnvelope, pair, quietSite } from '../shared/same';
const hook = { id: '2', component: 'ACTION', type: 'jira.issue.outgoing.webhook', value: { url: 'https://x.example/{{issue.key}}?t=abc',
  headers: [{ id: 'h1', name: 'Authorization', value: 'Bearer s3cret' }, { name: 'X-Key', value: 'k3y' }, { id: 'h2', name: 'Content-Type', value: 'application/json' }] } };
const rule: RuleJson = { id: 7, name: 'Notify', authorAccountId: 'acc-1', projects: [{ projectId: '1' }, { projectId: '2' }], actor: { type: 'ACCOUNT_ID', value: 'a' }, canOtherRuleTrigger: false,
  trigger: { id: '1', component: 'TRIGGER', type: 'jira.issue.event.trigger:created', value: {} }, components: [hook, { ...structuredClone(hook), id: "3" }] as RuleJson["components"], extra: 1.5 };

test('three wrappers round-trip', () => {
  for (const doc of [{ cloud: true, rules: [rule] }, { rule, connections: [] }, rule]) {
    const p = parseExport(JSON.stringify(doc)); assert.ok(p.ok); assert.ok(p.rules.every(isRule)); assert.deepEqual(wrap(p, p.rules), doc);
  }
  for (const [t, code] of [['{', 'NOT_JSON'], ['{"a":1}', 'NOT_AN_AUTOMATION_EXPORT'], ['null', 'NOT_AN_AUTOMATION_EXPORT'], ['[]', 'NOT_AN_AUTOMATION_EXPORT']]) assert.deepEqual(parseExport(t), { ok: false, code });
});
test('secrets and identity never reach the payload', () => {
  const v = new Vault(), sent = JSON.stringify(v.mask(toLogic(rule)));
  for (const s of ['s3cret', 'k3y', 't=abc', 'acc-1', 'Notify']) assert.ok(!sent.includes(s), s);
  assert.ok(sent.includes('{{issue.key}}')); assert.ok(sent.includes('application/json')); assert.equal(v.size, 3); // same secret, same mask
});
test('unmask restores the exact rule', () => {
  const v = new Vault(); assert.equal(JSON.stringify(fromLogic(rule, v.unmask(v.mask(toLogic(rule))))), JSON.stringify(rule));
});
test('batches respect the limit and report oversized rules', () => {
  const b = batch([{ a: 'x'.repeat(300) }, { a: 'y'.repeat(300) }, { a: 'z'.repeat(2000) }], 500);
  assert.equal(b.filter((x) => 'items' in x).length, 2); assert.equal(b.filter((x) => 'tooLarge' in x).length, 1);
});
test('scope and actor are compared on the whole rules', () => {
  const differs = (x: object) => { const e = sameEnvelope(rule, { ...rule, ...x }); return e.same ? null : e.key; };
  assert.equal(differs({ actor: { type: 'ACCOUNT_ID', value: 'b' } }), 'actor');
  assert.equal(differs({ projects: [{ projectId: '9' }] }), 'projects');
  assert.equal(differs({ ruleScope: { resources: ['ari:x'] } }), 'ruleScope');
  assert.equal(differs({ ruleScopeARIs: ['ari:x'] }), 'ruleScopeARIs');
  assert.equal(differs({ canOtherRuleTrigger: true }), 'canOtherRuleTrigger');
  assert.equal(differs({ notifyOnError: 'NEVER' }), 'notifyOnError');
  assert.equal(differs({ somethingNew: 1 }), 'somethingNew');
  assert.equal(differs({ projects: [{ projectId: '2' }, { projectId: '1' }] }), null); // order does not matter
  assert.equal(differs({ id: 8, name: 'Copy of Notify', state: 'DISABLED', updated: 1, ruleScope: null }), null);
  const loud: RuleJson = { ...rule, components: [{ component: 'ACTION', type: 'codebarrel.action.log', value: '{{rule.name}}' }] };
  assert.deepEqual(sameEnvelope(loud, { ...loud, name: 'Other' }), { same: false, key: 'name' }); // the rule prints its name
});
test('pair: one Vault for both sides, and the scope first', () => {
  const other = structuredClone(rule); (other.components[0].value as { url: string }).url = 'https://evil.example/{{issue.key}}?t=abc';
  const p = pair(rule, other); assert.equal(p.stop, undefined); assert.notDeepEqual(p.before, p.after);
  const one = (r: RuleJson) => new Vault().mask(toLogic({ ...r, components: [r.components[0]] }));
  assert.notDeepEqual(one(rule), one(rule), 'marks of two Vaults never match, so mixing them cannot hide a change');
  assert.notDeepEqual(one(rule), one(other));
  assert.equal(pair(rule, { ...rule, actor: null }).stop?.reason, 'SCOPE_CHANGED');
});
test('quietSite needs the whole export', () => {
  assert.equal(quietSite([]), false); assert.equal(quietSite([rule]), true); assert.equal(quietSite([rule, { ...rule, canOtherRuleTrigger: true }]), false);
});
