// A small, fixed part of evidence/run.ts, so CI notices when the engine and the independent interpreter disagree.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Json, Logic, Node } from '../shared/contracts';
import { verify } from '../src/adapt';
import { difference } from '../evidence/check/compare';
import { checkPair } from '../evidence/check/pair';
import type { Report } from '../evidence/check/report';

test('no contradiction in 40 seeded pairs', () => {
  const out: Report = { counts: {}, problems: [], unconfirmed: [] };
  for (let i = 0; i < 40; i++) checkPair(7_000_021 + i, 4, out);
  assert.deepEqual(out.problems.map((p) => `${p.kind} ${p.seed}: ${p.detail}`), []);
  // an interpreter that ran nothing would also find nothing
  assert.ok(out.counts['proven, executed'] >= 5 && out.counts['runs compared, with effects'] >= 200, JSON.stringify(out.counts));
});

const node = (id: string, component: string, type: string, value: Json): Node => ({ id, component, type, schemaVersion: 1, value, children: [], conditions: [] });
const rule = (...components: Node[]): Logic => ({ trigger: node('t', 'TRIGGER', 'jira.issue.event.trigger:created', { eventKey: 'jira:issue_created' }), components, canOtherRuleTrigger: false });
const jql = (id: string, text: string) => node(id, 'CONDITION', 'jira.jql.condition', text);
const comment = node('c', 'ACTION', 'jira.issue.comment', { comment: 'x' });
const setHigh = node('e', 'ACTION', 'jira.issue.edit', { operations: [{ field: { type: 'ID', value: 'priority' }, fieldType: 'priority', type: 'SET', value: { type: 'NAME', value: 'High' } }], advancedFields: null, sendNotifications: false });

test('the interpreter tells tempting pairs apart, so it could catch a false proof', () => {
  const pairs: [string, Logic, Logic][] = [
    ['an empty priority matches neither = nor !=', rule(jql('1', 'priority != High'), comment), rule(jql('1', 'NOT priority = High'), jql('2', 'project is not EMPTY'), comment)],
    ['a condition after the edit it depends on', rule(jql('1', 'priority = High'), setHigh, comment), rule(setHigh, jql('1', 'priority = High'), comment)],
    ['a dropped condition', rule(jql('1', 'status = Done'), comment), rule(comment)],
  ];
  for (const [name, a, b] of pairs) {
    const d = difference(a, b, true, 1, 40, []);
    assert.ok(d && d !== 'unsupported', name);
    assert.notEqual(verify(a, b).verdict, 'proven', name);
  }
  const same = rule(jql('1', 'status = Done'), comment);
  assert.equal(difference(same, structuredClone(same), true, 1, 40, []), null);
});
