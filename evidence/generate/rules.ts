// evidence/generate/rules.ts - seeded rules.
import type { Json, Logic, Node } from '../../shared/contracts';
import { copy, type Rng } from './rng';
import { FIELD, quote, valuesOf } from './spelling';

export class RuleMaker {
  protected n = 0;
  /** A rule keeps to two or three fields, so conditions repeat, overlap and collide with its own edits. */
  protected fields: typeof FIELD;
  constructor(readonly r: Rng) { this.fields = [r.pick(FIELD), r.pick(FIELD), r.pick(FIELD)]; }
  node(component: string, type: string, value: Json, more: Partial<Node> = {}): Node {
    return { id: String(++this.n), component, type, schemaVersion: 1, value, children: [], conditions: [], ...more };
  }
  jql(depth = 0): string {
    const { r } = this, x = r.next();
    if (depth < 2 && x < 0.22) return `${this.jql(depth + 1)} AND ${this.jql(depth + 1)}`;
    if (depth < 2 && x < 0.36) return `${depth ? '(' : ''}${this.jql(depth + 1)} OR ${this.jql(depth + 1)}${depth ? ')' : ''}`;
    if (x < 0.41) return `NOT (${this.jql(2)})`;
    if (x < 0.45) return r.pick(['labels = vip', 'labels != vip', 'labels in (vip, ops)', 'labels is EMPTY']);
    if (x < 0.49) return r.pick(['updated <= -14d', 'development[pullrequests].open = 0', 'summary ~ "outage"', 'assignee = currentUser()']);
    if (x < 0.53) return r.pick(['statusCategory = Done', 'statusCategory != Done']);
    if (x < 0.58) return r.pick(['project = LUM', 'project = "Lumbra Freight"', 'project != LUM', 'project = 10050']);
    if (x < 0.60) return 'priority = "{{triggerIssue.priority.name}}"';
    const f = r.pick(this.fields), name = r.pick(f.jql), v = quote(r.pick(r.chance(0.8) ? f.name : f.id)), w = quote(r.pick(f.name));
    return r.pick([`${name} = ${v}`, `${name} = ${v}`, `${name} != ${v}`, `${name} in (${v}, ${w})`, `${name} not in (${v}, ${w})`, `${name} is EMPTY`, `${name} is not EMPTY`]);
  }
  condition(): Node {
    const { r } = this, x = r.next();
    if (x < 0.45) return this.node('CONDITION', 'jira.jql.condition', this.jql());
    if (x < 0.85) {
      const f = r.pick(this.fields), type = r.chance(0.5) ? 'ID' : 'NAME', values = valuesOf(f, type, r);
      const comparison = r.pick(['EQUALS', 'EQUALS', 'EQUALS', 'NOT_EQUAL', 'ONE_OF', 'EMPTY', 'NOT_EMPTY', 'STARTS_WITH']), list = comparison === 'ONE_OF';
      return this.node('CONDITION', 'jira.issue.condition', { selectedField: r.pick(f.ids), selectedFieldType: f.ids[0].value, comparison,
        compareValue: { type, modifier: null, value: list ? JSON.stringify(values) : r.pick(values), multiValue: list, source: null } }, { schemaVersion: 3 });
    }
    if (x < 0.97) return this.node('CONDITION', 'jira.comparator.condition', { first: r.pick(['{{issue.priority.name}}', '{{issue.status.name}}', '{{issue.latest.priority.name}}', '{{issue.assignee}}', '{{webhookData.kind}}', '{{note}}']),
      second: r.pick(['High', 'Low', 'Done', '', '{{triggerIssue.priority.name}}']), operator: r.pick(['EQUALS', 'EQUALS', 'NOT_EQUALS', 'REGEX_CONTAINS']) });
    return this.node('CONDITION', 'jira.issues.related.condition', { relatedType: 'subtasks', linkTypes: [], operator: 'allmatch', compareJql: 'statusCategory = Done', relatedJql: '', jql: '' });
  }
  edit(): Node {
    const { r } = this, operations: Json[] = [];
    for (let i = r.chance(0.2) ? 2 : 1; i > 0; i--) {
      const f = r.pick(this.fields.filter((x) => x.jql[0] !== 'status').concat(FIELD[0])), type = r.pick(['ID', 'NAME']);
      operations.push(r.chance(0.12) ? { field: { type: 'ID', value: 'duedate' }, fieldType: 'duedate', type: 'SET', value: r.pick(['2027-01-04', '{{now.plusDays(1)}}', '{{issue.duedate}}']) }
        : { field: r.pick(f.ids), fieldType: f.ids[0].value, type: 'SET', value: r.chance(0.12) ? r.pick([null, '{{issue.priority.name}}', '{{note}}']) : { type, value: r.pick(valuesOf(f, type, r)) } });
    }
    return this.node('ACTION', 'jira.issue.edit', { operations, advancedFields: r.chance(0.04) ? '{"fields":{"environment":"x"}}' : null, sendNotifications: r.chance(0.25), useLegacyRendering: false }, { schemaVersion: 10 });
  }
  refetch(): Node { return this.node('ACTION', 'jira.issue.refresh.issue', { delayMs: null }); }
  action(): Node {
    const { r } = this, x = r.next();
    if (x < 0.34) return this.edit();
    if (x < 0.46) return this.node('ACTION', 'jira.issue.transition', { operations: [], advancedFields: null, sendNotifications: true, destinationStatus: { type: 'NAME', value: r.pick(['Done', 'In Review']) }, transitionMatch: '' }, { schemaVersion: 10 });
    if (x < 0.62) return this.node('ACTION', 'jira.issue.comment', { comment: r.pick(['On it.', 'Priority is {{issue.priority.name}}', 'Was {{triggerIssue.status.name}}', 'Note: {{note}}', '{{issue.latest.status.name}}', 'At {{now}}', 'Found {{lookupIssues}}']), publicComment: false, sendNotifications: true, addCommentOnce: false });
    if (x < 0.74) return this.node('ACTION', 'jira.issue.outgoing.webhook', { url: 'https://hooks.example.invalid/a', method: 'POST', customBody: r.pick(['{{issue.key}} {{issue.priority.name}}', 'ping']) });
    if (x < 0.86) return this.refetch();
    if (x < 0.91) return this.node('ACTION', 'jira.create.variable', { id: '_customsmartvalue_id_1', name: { type: 'FREE', value: 'note' }, type: 'SMART', query: { type: 'SMART', value: r.pick(['{{issue.priority.name}}', 'High', '{{issue.latest.status.name}}']) }, lazy: false });
    if (x < 0.94) return this.node('ACTION', 'jira.lookup.issues', { id: '_customsmartvalue_id_2', name: { type: 'FREE', value: 'lookupIssues' }, type: 'JQL', query: { type: 'SMART', value: this.jql(1) }, lazy: false });
    if (x < 0.97) return this.node('ACTION', 'codebarrel.action.log', r.pick(['Checked {{issue.key}}', '{{issue.priority.name}}']));
    return this.node('ACTION', 'com.example.marketplace.page-oncall', { schedule: 'primary' });
  }
  ifElse(depth: number, inBranch: boolean): Node {
    const { r } = this, paths: Node[] = [];
    const path = (conditions: Node[]) => paths.push(this.node('CONDITION_BLOCK', 'jira.condition.if.block', { conditionMatchType: 'ALL' }, { conditions, children: this.steps(1 + r.int(3), depth + 1, inBranch) }));
    for (let i = r.pick([1, 1, 2]); i > 0; i--) path(r.chance(0.25) ? [this.condition(), this.condition()] : [this.condition()]);
    if (r.chance(0.4)) path([]);
    return this.node('CONDITION', 'jira.condition.container.block', {}, { children: paths });
  }
  branch(depth: number): Node {
    const { r } = this, relatedType = r.pick(['jql', 'jql', 'jql', 'current', 'parent', 'subtasks']);
    const children = this.steps(1 + r.int(3), depth, true); if (r.chance(0.6)) children.unshift(this.condition());
    return this.node('BRANCH', 'jira.issue.related', { relatedType, jql: relatedType === 'jql' ? this.jql(1) : '', linkTypes: [], onlyUpdatedIssues: false, processIssuesInBulk: false }, { children });
  }
  steps(n: number, depth = 0, inBranch = false): Node[] {
    const { r } = this, out: Node[] = [];
    while (out.length < n) {
      const x = r.next();
      if (x < 0.3) out.push(this.condition());
      else if (x < 0.4 && depth < 2) out.push(this.ifElse(depth, inBranch));
      else if (x < 0.48 && !inBranch && depth === 0) out.push(this.branch(depth));
      else if (x < 0.55 && out.length) out.push({ ...copy(r.pick(out.filter((o) => !o.children?.length).concat(this.condition()))), id: String(++this.n) });   // repeated steps are common in real rules
      else out.push(this.action());
    }
    return out;
  }
  rule(): Logic {
    const { r } = this;
    const [type, value] = r.pick<[string, Json]>([['jira.issue.event.trigger:created', { eventKey: 'jira:issue_created', issueEvent: 'issue_created' }], ['jira.issue.field.changed', { fields: [{ value: 'priority', type: 'field' }], actions: [] }],
      ['jira.issue.event.trigger:transitioned', { eventKey: 'jira:issue_updated', issueEvent: 'issue_generic', fromStatus: [], toStatus: [{ type: 'NAME', value: 'Done' }] }],
      ['jira.jql.scheduled', { schedule: { cronExpression: '0 0 9 ? * MON-FRI *', method: 'CRON', rate: 0, rateInterval: 86400 }, jql: this.jql(1), executionMode: 'jql', onlyUpdatedIssues: false, processIssuesInBulk: false }]]);
    const trigger = this.node('TRIGGER', type, value, r.chance(0.12) ? { conditions: [this.condition()] } : {});
    const components = this.steps(2 + r.int(4)); if (r.chance(0.6)) components.unshift(this.condition());
    if (components.every((c) => c.component === 'CONDITION')) components.push(this.action());
    return { trigger, components, canOtherRuleTrigger: false };
  }
}
