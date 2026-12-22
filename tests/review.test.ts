// tests/review.test.ts - each risk is found where it is, and not where it is not.
import { test } from 'node:test'; import { strict as assert } from 'node:assert';
import type { RuleJson } from '../shared/envelope';
import { added, review } from '../shared/review';
import type { ActionError, ReviewRuleOut } from '../shared/tool-contracts';
import { reviewRule } from '../src/index';
import { comment, hook, made, node, text } from './helpers/tools';

const codes = (r: RuleJson) => review(r).map((f) => f.code);
const quiet = (...c: unknown[]): RuleJson => ({ ...made(...c), canOtherRuleTrigger: false, notifyOnError: 'FIRSTERROR' });
const ask = (instruction: string, act = false) => node('2', 'ACTION', 'rovo.invoke-agent.action', { agentInstruction: instruction, allowAgentToExecuteActions: act });
const event = (r: RuleJson, type: string, value: unknown): RuleJson => ({ ...r, canOtherRuleTrigger: true, trigger: node('1', 'TRIGGER', type, value) as RuleJson['trigger'] });

test('a plain rule has nothing to look at', () => assert.deepEqual(codes(quiet(comment('Thanks {{issue.reporter.displayName}}'))), []));
test('text from other people that reaches an agent', () => {
  assert.deepEqual(codes(quiet(ask('Summarize {{issue.description}}'))), ['UNTRUSTED_TEXT_TO_AI']);
  assert.deepEqual(codes(quiet(ask('Sort {{webhookData.items}}', true))), ['UNTRUSTED_TEXT_TO_AI', 'AI_CAN_ACT']);
  assert.deepEqual(codes(quiet(ask('Write a weekly summary for {{issue.key}}'))), []);
  assert.deepEqual(codes(quiet(comment('{{issue.description}}'))), []); // no agent
});
test('a secret is found, never shown, and a reference to one is not a secret', () => {
  const secret = 'hunter2 with, spaces';
  const r = quiet(comment(`password: "${secret}"`)), out = reviewRule({ rule: text(r) }) as ReviewRuleOut;
  assert.equal(out.findings[0]!.code, 'SECRET_IN_TEXT'); assert.ok(!text(out).includes('hunter2') && !text(out).includes('spaces'));
  const web = (headers: unknown[]) => codes(quiet({ ...hook('1', 'https://a.example/x'), value: { url: 'https://a.example/x', headers } }));
  assert.ok(web([{ name: 'Authorization', value: 'plain words here' }]).includes('SECRET_IN_TEXT')); assert.ok(web([{ name: 'X-Api-Key', value: 'abcdef' }]).includes('SECRET_IN_TEXT'));
  assert.deepEqual(web([{ name: 'Authorization', value: '{{t}}' }, { name: 'Content-Type', value: 'text/plain' }]), ['SENDS_DATA_OUT']);
  for (const ok of ['password: {{secret}}', 'token=SECRET_1', 'Authorization: Bearer {{t}}', 'Reset your password.']) assert.deepEqual(codes(quiet(comment(ok))), [], ok);
});
test('loops need the same event, status or field, and "Allow rule trigger"', () => {
  const moved = 'jira.issue.event.trigger:transitioned', changed = 'jira.issue.field.changed', to = (value: string) => ({ destinationStatus: { type: 'NAME', value } });
  const move = quiet(node('3', 'ACTION', 'jira.issue.transition', to('Done')));
  assert.deepEqual(codes(event(move, moved, { toStatus: [{ type: 'NAME', value: 'done' }] })), ['MAY_LOOP']);
  assert.deepEqual(codes(event(move, moved, { toStatus: [{ type: 'NAME', value: 'To Do' }] })), []);
  assert.deepEqual(codes(event(move, moved, { toStatus: [{ type: 'ID', value: '3' }] })), ['MAY_LOOP']); // a name and an id can't be compared
  assert.deepEqual(codes({ ...event(move, moved, {}), canOtherRuleTrigger: false }), []);
  const edit = quiet(node('4', 'ACTION', 'jira.issue.edit', { operations: [{ field: { type: 'ID', value: 'priority' } }] }));
  assert.deepEqual(codes(event(edit, changed, { fields: [{ value: 'Priority' }] })), ['MAY_LOOP']);
  assert.deepEqual(codes(event(edit, changed, { fields: [{ value: 'Due date' }] })), []);
});
test('the other checks, also inside a branch, and the most serious first', () => {
  const inside = { ...node('5', 'BRANCH', 'jira.issue.related', {}), children: [hook('6', 'https://example.com/x'), node('7', 'ACTION', 'jira.issue.delete.comment', {})] };
  assert.deepEqual(codes({ ...quiet(inside), notifyOnError: 'NEVER', trigger: node('1', 'TRIGGER', 'jira.incoming.webhook', { webhookToken: 'given-by-jira' }) as RuleJson['trigger'] }),
    ['DELETES_DATA', 'SILENT_FAILURE', 'OPEN_ENTRY_POINT', 'SENDS_DATA_OUT']);
});
test('only new risks count as added', () => {
  const one = review(quiet(hook('1', 'https://a.example'))), two = review(quiet(hook('8', 'https://a.example'), hook('9', 'https://b.example')));
  assert.equal(added(one, one).length, 0); assert.equal(added(one, two).length, 1); assert.equal(added(two, one).length, 0);
});
test('the tool says what it looked for, and refuses what is not a rule', () => {
  const out = reviewRule({ rule: text(quiet(comment('hi'))) }) as ReviewRuleOut;
  assert.deepEqual(out.findings, []); assert.equal(out.checked_for.length, 8); assert.match(out.limits, /does not mean/);
  assert.equal((reviewRule({ rule: '{"a":1}' }) as ActionError).error, 'NOT_A_RULE'); assert.equal((reviewRule(null) as ActionError).error, 'INVALID_INPUT');
});

const v = (name: string, value: string) => node('5', 'ACTION', 'jira.create.variable', { name: { type: 'FREE', value: name }, query: { type: 'SMART', value } });
const agent = (text: string) => node('6', 'ACTION', 'rovo.invoke-agent.action', { agentInstruction: text });
test('outside text is followed through a variable, and a count or a status is not outside text', () => {
  const hit = (...c: Parameters<typeof made>) => codes(quiet(...c)).includes('UNTRUSTED_TEXT_TO_AI');
  assert.ok(hit(v('txt', '{{issue.description}}'), agent('Do {{txt}}'))); assert.ok(hit(v('a', '{{issue.summary}}'), v('b', '{{a}}'), agent('{{b.trim()}}')));
  assert.ok(!hit(v('key', '{{issue.description}}'), agent('{{issue.key}}'))); assert.ok(!hit(agent('{{txt}}'), v('txt', '{{issue.description}}')));
  for (const n of ['Résumé text', 'a.b', 'x (1)', 'cafe\u0301']) assert.ok(hit(v(n, '{{issue.description}}'), agent(`Do {{${n}}}`)), n);
  for (const s of ['{{webhookData.status}}', '{{webResponse.body.status}}', '{{webhookData.comments.size}}', '{{pullRequest.title}}', '{{commit.message}}', '{{lookupIssues}}']) assert.ok(hit(agent(s)), s);
  for (const s of ['{{issue.comments.size}}', '{{issue.description.length}}', '{{webhookResponse.status}}']) assert.ok(!hit(agent(s)), s);
});
test('a secret in a variable counts, a sentence about passwords does not', () => {
  assert.ok(codes(quiet(v('api_token', 'abc123xyz789'))).includes('SECRET_IN_TEXT')); assert.deepEqual(codes(quiet(v('api_token', '{{vault}}'))), []);
  for (const s of ['Password: required', 'Reset token: see the wiki', 'password=[redacted]', 'password: %PASSWORD%']) assert.deepEqual(codes(quiet(comment(s))), [], s);
});
test('a loop through a watched field, and a trigger type with an odd name', () => {
  const on = (type: string, value: object, action: ReturnType<typeof node>) => codes({ ...quiet(action), canOtherRuleTrigger: true, trigger: node('1', 'TRIGGER', type, value) } as never);
  const status = { fields: [{ type: 'ID', value: 'status' }] }, move = node('2', 'ACTION', 'jira.issue.transition', { destinationStatus: { type: 'NAME', value: 'Done' } });
  assert.deepEqual(on('jira.issue.field.changed', status, move), ['MAY_LOOP']); assert.deepEqual(on('jira.issue.field.changed', { fields: [{ type: 'ID', value: 'priority' }] }, move), []);
  for (const t of ['constructor', 'toString', '__proto__']) assert.deepEqual(on(t, {}, move), []);
});
