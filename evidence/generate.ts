// evidence/generate.ts - seeded rules, tempting edits of them, and concrete worlds to run them in.
import type { Json, Logic, Node } from '../shared/contracts';
import { fieldId, KNOWN, NEVER_EMPTY, parseJql, type Fields, type Item, type Option, type World } from './interpreter';

/** mulberry32: small, seeded and good enough to pick test cases. */
export class Rng {
  constructor(private s: number) {}
  next(): number { let t = (this.s = (this.s + 0x6d2b79f5) | 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  int(n: number): number { return Math.floor(this.next() * n); }
  chance(p: number): boolean { return this.next() < p; }
  pick<T>(l: readonly T[]): T { return l[this.int(l.length)]; }
}
export const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

// ---------- rules ----------
// The same field and value are spelled in several ways on purpose: that is where a checker is tempted to assume too much.
const FIELD: { ids: { type: string; value: string }[]; jql: string[]; id: string[]; name: string[] }[] = [
  { ids: [{ type: 'ID', value: 'priority' }, { type: 'NAME', value: 'Priority' }], jql: ['priority'], id: ['1', '2'], name: ['High', 'Low'] },
  { ids: [{ type: 'ID', value: 'issuetype' }], jql: ['issuetype', 'type'], id: ['10001', '10002'], name: ['Bug', 'Task'] },
  { ids: [{ type: 'ID', value: 'status' }], jql: ['status'], id: ['3'], name: ['Done', 'In Review'] },
  { ids: [{ type: 'ID', value: 'customfield_10080' }, { type: 'NAME', value: 'Team' }], jql: ['cf[10080]', 'Team'], id: ['10200', '10201'], name: ['Platform', 'Support'] },
  { ids: [{ type: 'ID', value: 'assignee' }], jql: ['assignee'], id: ['ana'], name: ['ana'] },
  { ids: [{ type: 'ID', value: 'resolution' }], jql: ['resolution'], id: ['5'], name: ['Unresolved', 'Fixed'] },
];
/** Exports carry names under type ID as well, so now and then the text is not of the declared kind. */
const valuesOf = (f: (typeof FIELD)[number], type: string, r: Rng) => ((type === 'ID') !== r.chance(0.15) ? f.id : f.name);
const quote = (v: string) => (/^[\w-]+$/.test(v) ? v : `"${v}"`);

export class RuleMaker {
  private n = 0;
  /** A rule keeps to two or three fields, so conditions repeat, overlap and collide with its own edits. */
  private fields: typeof FIELD;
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

// ---------- tempting edits ----------
type Edit = (g: RuleMaker, x: Logic) => boolean;                       // changes `x` in place; false when it does not apply
const lists = (x: Logic): Node[][] => { const out = [x.components]; const walk = (n: Node) => { if (n.component === 'BRANCH' || n.component === 'CONDITION_BLOCK') out.push(n.children!); n.children?.forEach(walk); }; x.components.forEach(walk); return out; };
const spots = (x: Logic, ok: (n: Node, next?: Node) => boolean) => lists(x).flatMap((l) => l.flatMap((n, i) => (ok(n, l[i + 1]) ? [{ l, i }] : [])));
const everyNode = (x: Logic): Node[] => { const out: Node[] = []; const walk = (n: Node) => { out.push(n); n.conditions?.forEach(walk); n.children?.forEach(walk); }; [...(x.trigger.conditions ?? []), ...x.components].forEach(walk); return out; };
const loose = (n?: Node) => n?.component === 'CONDITION' && n.type !== 'jira.condition.container.block';
const isJql = (n?: Node) => n?.type === 'jira.jql.condition';
const at = (g: RuleMaker, s: { l: Node[]; i: number }[], f: (l: Node[], i: number) => void) => { if (!s.length) return false; const { l, i } = g.r.pick(s); f(l, i); return true; };
const swap = (l: Node[], i: number) => { [l[i], l[i + 1]] = [l[i + 1], l[i]]; };

export const EDITS: Record<string, Edit> = {
  'drop step': (g, x) => at(g, spots(x, () => true), (l, i) => l.splice(i, 1)),
  'drop condition': (g, x) => at(g, spots(x, loose), (l, i) => l.splice(i, 1)),
  'drop repeated condition': (g, x) => { const seen = new Set<string>(); return at(g, spots(x, loose).filter(({ l, i }) => { const k = JSON.stringify([l[i].type, l[i].value]); return seen.has(k) || !seen.add(k); }), (l, i) => l.splice(i, 1)); },
  'repeat condition later': (g, x) => at(g, spots(x, loose), (l, i) => l.splice(i + 1 + g.r.int(l.length - i), 0, { ...copy(l[i]), id: '900' })),
  'swap steps': (g, x) => at(g, spots(x, (_, next) => !!next), swap),
  'swap conditions': (g, x) => at(g, spots(x, (n, next) => loose(n) && loose(next)), swap),
  'move across re-fetch': (g, x) => at(g, spots(x, (n, next) => !!next && [n.type, next.type].includes('jira.issue.refresh.issue')), swap),
  'drop re-fetch': (g, x) => at(g, spots(x, (n) => n.type === 'jira.issue.refresh.issue'), (l, i) => l.splice(i, 1)),
  negate: (g, x) => { const all = everyNode(x).filter((n) => isJql(n) || n.type === 'jira.issue.condition' || n.type === 'jira.comparator.condition'); if (!all.length) return false; const n = g.r.pick(all), v = n.value as Record<string, Json>;
    if (isJql(n)) n.value = String(n.value).includes(' = ') && g.r.chance(0.7) ? String(n.value).replace(' = ', ' != ') : `NOT (${n.value})`;
    else if (n.type === 'jira.comparator.condition') v.operator = v.operator === 'EQUALS' ? 'NOT_EQUALS' : 'EQUALS';
    else v.comparison = ({ EQUALS: 'NOT_EQUAL', NOT_EQUAL: 'EQUALS', EMPTY: 'NOT_EMPTY', NOT_EMPTY: 'EMPTY' } as Record<string, string>)[String(v.comparison)] ?? 'EQUALS'; return true; },
  'lift into trigger': (g, x) => at(g, spots(x, loose).filter(({ l }) => l === x.components), (l, i) => { (x.trigger.conditions ??= []).push(l.splice(i, 1)[0]); }),
  'lift first condition': (_, x) => { if (!loose(x.components[0])) return false; (x.trigger.conditions ??= []).push(x.components.shift()!); return true; },
  'merge edits': (g, x) => at(g, spots(x, (n, next) => n.type === 'jira.issue.edit' && next?.type === n.type), (l, i) => { const [a, b] = [l[i].value, l[i + 1].value] as { operations: Json[] }[]; a.operations.push(...b.operations); l.splice(i + 1, 1); }),
  'merge edits across a step': (g, x) => at(g, spots(x, (n) => n.type === 'jira.issue.edit').filter(({ l, i }) => l[i + 2]?.type === 'jira.issue.edit'), (l, i) => { const [a, b] = [l[i].value, l[i + 2].value] as { operations: Json[] }[]; a.operations.push(...b.operations); l.splice(i + 2, 1); }),
  'split edit': (g, x) => at(g, spots(x, (n) => n.type === 'jira.issue.edit' && (n.value as { operations: Json[] }).operations.length > 1), (l, i) => { const b = copy(l[i]); (l[i].value as { operations: Json[] }).operations.pop(); (b.value as { operations: Json[] }).operations.splice(0, 1); b.id = '901'; l.splice(i + 1, 0, b); }),
  'merge JQL': (g, x) => at(g, spots(x, (n, next) => isJql(n) && isJql(next)), (l, i) => { l[i].value = `(${l[i].value}) AND (${l[i + 1].value})`; l.splice(i + 1, 1); }),
  'merge JQL without parentheses': (g, x) => at(g, spots(x, (n, next) => isJql(n) && isJql(next)), (l, i) => { l[i].value = `${l[i].value} AND ${l[i + 1].value}`; l.splice(i + 1, 1); }),
  'push into branch JQL': (g, x) => at(g, spots(x, (n) => n.component === 'BRANCH' && isJql(n.children?.[0]) && (n.value as { relatedType: string }).relatedType === 'jql'), (l, i) => { const v = l[i].value as { jql: string }; v.jql = `(${v.jql}) AND (${l[i].children!.shift()!.value})`; }),
  'push into scheduled JQL': (_, x) => { const v = x.trigger.value as { jql: string }; if (x.trigger.type !== 'jira.jql.scheduled' || !isJql(x.components[0])) return false; v.jql = `(${v.jql}) AND (${x.components.shift()!.value})`; return true; },
  'change constant': (g, x) => { const s = JSON.stringify(x), found = ['High', 'Low', 'Done', 'In Review', 'Bug', 'Task', 'Platform', 'Support', '10200', '10001', 'ping'].filter((w) => s.includes(w)); if (!found.length) return false;
    const w = g.r.pick(found), hits = [...s.matchAll(new RegExp(w, 'g'))], h = g.r.pick(hits), to = g.r.pick(['Low', 'High', 'Done', 'Bug', w.toLowerCase(), '10201'].filter((y) => y !== w)); Object.assign(x, JSON.parse(s.slice(0, h.index) + to + s.slice(h.index + w.length))); return true; },
  'step into the path above': (g, x) => at(g, spots(x, (n, next) => !!next && n.type === 'jira.condition.container.block'), (l, i) => { l[i].children!.at(-1)!.children!.push(...l.splice(i + 1, 1)); }),
  'step out of its path': (g, x) => at(g, spots(x, (n) => n.type === 'jira.condition.container.block' && !!n.children?.at(-1)?.children?.length), (l, i) => { l.splice(i + 1, 0, l[i].children!.at(-1)!.children!.pop()!); }),
  'if to loose condition': (g, x) => at(g, spots(x, (n) => n.type === 'jira.condition.container.block' && n.children?.length === 1), (l, i) => { const p = l[i].children![0]; l.splice(i, 1, ...p.conditions!, ...p.children!); }),
  'loose condition to if': (g, x) => at(g, spots(x, (n, next) => loose(n) && !!next && next.component !== 'BRANCH'), (l, i) => { const [c, ...rest] = l.splice(i); l.push(g.node('CONDITION', 'jira.condition.container.block', {}, { children: [g.node('CONDITION_BLOCK', 'jira.condition.if.block', { conditionMatchType: 'ALL' }, { conditions: [c], children: rest })] })); }),
  'swap paths': (g, x) => { const all = everyNode(x).filter((n) => n.type === 'jira.condition.container.block' && n.children!.length > 1); if (!all.length) return false; swap(g.r.pick(all).children!, 0); return true; },
  'drop path': (g, x) => { const all = everyNode(x).filter((n) => n.type === 'jira.condition.container.block' && n.children!.length > 1); if (!all.length) return false; const c = g.r.pick(all).children!; c.splice(g.r.int(c.length), 1); return true; },
  'other spelling': (g, x) => { const all = everyNode(x).filter((n) => /"type":"(ID|NAME)"/.test(JSON.stringify(n.value))); if (!all.length) return false; const n = g.r.pick(all), s = JSON.stringify(n.value); n.value = JSON.parse(s.replace(/"type":"(ID|NAME)"/, (_, t) => `"type":"${t === 'ID' ? 'NAME' : 'ID'}"`)); return true; },
};
/** A rule and one or two tempting edits of it. */
export function makePair(seed: number): { before: Logic; after: Logic; edits: string[] } {
  for (let k = 0; ; k++) {
    const g = new RuleMaker(new Rng(seed + k * 0x9e3779b1)), before = g.rule(), after = copy(before), edits: string[] = [];
    const names = Object.keys(EDITS);
    for (let tries = 0, want = g.r.chance(0.25) ? 2 : 1; tries < 40 && edits.length < want; tries++) { const e = g.r.pick(names); if (EDITS[e](g, after)) edits.push(e); }
    if (edits.length && JSON.stringify(before) !== JSON.stringify(after)) return { before, after, edits };
  }
}

// ---------- worlds ----------
interface Vocabulary { names: string[]; ids: string[]; literals: Map<string, { how: string; text: string }[]> }   // keyed by field reference
export function vocabulary(...rules: Logic[]): Vocabulary {
  const literals: Vocabulary['literals'] = new Map(), add = (ref: string, how: string, text?: string) => { const k = ref.toLowerCase(), l = literals.get(k) ?? []; if (text !== undefined && !l.some((x) => x.how === how && x.text === text)) l.push({ how, text }); literals.set(k, l); };
  const jql = (s: string) => { const walk = (q: ReturnType<typeof parseJql>): void => { if (q.op === 'and' || q.op === 'or') q.of.forEach(walk); else if (q.op === 'not') walk(q.of); else if ('values' in q) { add(q.field, 'JQL'); q.values.forEach((v) => add(q.field, 'JQL', v)); } }; try { walk(parseJql(s.replace(/\{\{.*?\}\}/g, 'High'))); } catch { /* unreadable: the interpreter reports it */ } };
  const walk = (n: Node) => {
    const v = (n.value ?? {}) as Record<string, never>;
    if (typeof n.value === 'string' && isJql(n)) jql(n.value);
    if (typeof (v as { jql?: Json }).jql === 'string') jql(v.jql);
    if (n.type === 'jira.lookup.issues') jql((v.query as { value: string }).value);
    if (n.type === 'jira.issue.condition') { const c = v.compareValue as { type: string; value: string } | null, ref = (v.selectedField as { value: string }).value; add(ref, 'ID'); if (c && c.value) (v.comparison === 'ONE_OF' ? JSON.parse(c.value) as string[] : [c.value]).forEach((t) => add(ref, c.type, t)); }
    // `{{issue.priority.name}} equals High`: some site must have a priority called High.
    if (n.type === 'jira.comparator.condition') { const f = /^\{\{issue\.(?:latest\.)?(\w+)(?:\.name)?\}\}$/.exec(String(v.first)); if (f && v.second && !String(v.second).includes('{{')) add(f[1], 'NAME', v.second); }
    for (const o of ((v as { operations?: { field: { value: string }; value: { type?: string; value?: string } | null }[] }).operations ?? [])) { add(o.field.value, 'ID'); if (o.value?.type) add(o.field.value, o.value.type, o.value.value); }
    if (n.type === 'jira.issue.transition') { const d = v.destinationStatus as { type: string; value: string }; add('status', d.type, d.value); }
    n.conditions?.forEach(walk); n.children?.forEach(walk);
  };
  for (const r of rules) { walk(r.trigger); r.components.forEach(walk); }
  add('priority', 'NAME', 'High'); add('status', 'NAME', 'Done');
  const refs = [...literals.keys()], blank = { customNames: {} } as World;
  return { names: refs.filter((x) => fieldId(blank, x) === undefined && x !== 'statuscategory'), ids: refs.flatMap((x) => (/^customfield_/.test(fieldId(blank, x) ?? '') ? [fieldId(blank, x)!] : [])), literals };
}
export function makeWorld(v: Vocabulary, seed: number): World {
  const r = new Rng(seed), customNames: Record<string, string> = {};
  for (const n of v.names) customNames[n] = r.chance(0.7) && v.ids.length ? r.pick(v.ids) : `customfield_9${v.names.indexOf(n)}`;
  const w: World = { seed, customNames, options: {}, trigger: { key: 'T-1', fields: {}, index: {} }, items: [] };
  for (const [ref, lits] of v.literals) {
    const id = fieldId(w, ref); if (id === undefined) continue;
    const all = (w.options[id] ??= []);
    // An id and a name in the rule may or may not be the same option of this site.
    for (const l of [...lits].sort(() => r.next() - 0.5)) {
      const slot: keyof Option = l.how === 'ID' ? (/^\d+$/.test(l.text) ? 'id' : r.pick(['id', 'name'] as const)) : l.how === 'NAME' ? 'name' : /^\d+$/.test(l.text) ? r.pick(['id', 'id', 'name'] as const) : id === 'project' ? r.pick(['key', 'name'] as const) : 'name';
      if (all.some((o) => o[slot] === l.text)) continue;
      const free = all.filter((o) => o[slot] === undefined || o[slot]!.startsWith('?'));
      if (free.length && r.chance(0.5)) r.pick(free)[slot] = l.text; else all.push({ id: `?${all.length}`, name: `?name ${all.length}`, [slot]: l.text });
    }
  }
  for (const id of new Set([...KNOWN.filter((k) => ['priority', 'resolution', 'duedate', ...NEVER_EMPTY].includes(k)), ...Object.keys(w.options)])) (w.options[id] ??= []).push({ id: `?other ${id}`, name: `?another ${id}` });
  const empty = r.pick([0.1, 0.3]), fields = (): Fields => Object.fromEntries(Object.entries(w.options).map(([id, o]) => [id, !NEVER_EMPTY.includes(id) && r.chance(empty) ? [] : [r.pick(o)]]));
  const item = (key: string): Item => { const f = fields(); return { key, fields: f, index: r.chance(0.5) ? { ...f } : { ...f, ...Object.fromEntries(Object.entries(fields()).filter(() => r.chance(0.4))) } }; };
  w.trigger = item('T-1');
  for (let i = r.pick([0, 1, 2, 3, 4]); i > 0; i--) w.items.push(item(`B-${i}`));
  return w;
}
