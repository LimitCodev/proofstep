// A rule as a list of steps in plain words.
import type { Logic, Node } from '../../../../shared/contracts';
import { words as W } from '../copy/words';
import { component, cut, field, hide, obj, val, type Obj } from './names';

function condition(n: Node): string {
  const v = n.value, o = obj(v), op = (x: unknown) => W.op[String(x)] ?? component(String(x ?? '')).toLowerCase();
  switch (n.type) {
    case 'jira.jql.condition': return typeof v === 'string' ? W.jql(v) : W.anyJql;
    case 'jira.issue.condition': return `${field(val(o.selectedField))} ${op(o.comparison)} ${val(o.compareValue)}`.trim();
    case 'jira.comparator.condition': return `${val(o.first)} ${op(o.operator)} ${val(o.second)}`.trim();
    case 'jira.issues.related.condition': return o.operator === 'allmatch' && o.compareJql
      ? W.relatedAll(o.relatedType === 'subtasks' ? W.subtasks : W.relatedItems, String(o.compareJql)) : W.related;
    case 'cmdb.condition.query': return W.objects(field(val(o.cmdbField)), cut(val(o.cmdbQuery)));
    default: return W.condition[n.type] ?? component(n.type);
  }
}

export function action(type: string, v: unknown): string {
  const o = obj(v);
  switch (type) {
    case 'jira.issue.edit': {
      const list = (Array.isArray(o.operations) ? o.operations : []).map((p: Obj) => {
        const f = field(val(p.field)), to = val(p.value);
        return p.type !== 'SET' ? W.edit(f) : to ? W.set(f, cut(to)) : W.clear(f);
      });
      return [...list, ...(o.advancedFields ? [W.editMore] : [])].join(', ') || W.editMore;
    }
    case 'jira.issue.transition': return W.moveTo(val(o.destinationStatus) || W.otherStatus);
    case 'jira.issue.comment': return W.comment(cut(val(o.comment)));
    case 'codebarrel.action.log': return W.log(cut(val(v)));
    case 'jira.issue.refresh.issue': return W.refetch;
    case 'jira.issue.assign': return W.assign;
    case 'jira.issue.create': return W.create;
    case 'jira.issue.outgoing.email': return o.subject ? W.emailAbout(cut(String(o.subject))) : W.email;
    case 'jira.issue.outgoing.webhook': return W.request;
    case 'slack.notification': return W.slack(val(o.channel));
    case 'jira.create.variable': return W.variable(val(o.name));
    case 'jira.lookup.issues': return W.lookup(cut(val(o.query) || val(o.jql)));
    default: return W.action[type] ?? W.run(component(type));
  }
}

function trigger(n: Node): string {
  const o = obj(n.value);
  if (n.type === 'jira.issue.field.changed' && o.fields?.length) return W.changes(val(o.fields.map((f: Obj) => field(val(f)))));
  if (n.type === 'jira.issue.event.trigger:transitioned' && o.toStatus?.length) return W.toStatus(val(o.toStatus));
  if (n.type === 'jira.jql.scheduled') return o.jql ? W.scheduleFor(String(o.jql)) : W.schedule;
  return W.trigger[n.type] ?? W.runs(component(n.type));
}

export interface Step { depth: number; lead: string; text: string; key: string }
/** The rule as a flat list, in the order it runs. Give it masked logic, so that no secret reaches the screen. */
export function steps(l: Logic): Step[] {
  const out: Step[] = [];
  const add = (n: Node, depth: number, lead: string, text: string) => out.push({ depth, lead, text: hide(text), key: JSON.stringify([n.type, n.value ?? null]) });
  const inside = (list: Node[] | null | undefined, depth: number) => { for (const n of list ?? []) walk(n, depth); };
  const walk = (n: Node, depth: number) => {
    if (n.type === 'jira.condition.container.block') { add(n, depth, W.path, ''); inside(n.children, depth + 1); return; }
    if (n.type === 'jira.condition.if.block') {
      if (n.conditions?.length) n.conditions.forEach((c, i) => add(c, depth, i ? (obj(n.value).conditionMatchType === 'ANY' ? W.orIf : W.andIf) : W.if, condition(c))); else add(n, depth, W.else, '');
      inside(n.children, depth + 1); return;
    }
    if (n.component === 'BRANCH') {
      const o = obj(n.value);
      add(n, depth, W.forEach, o.jql ? W.branchJql(String(o.jql)) : n.type === 'jira.smart.values.branch' ? W.branchValue(cut(val(o.query))) : W.branch[String(o.relatedType)] ?? W.branchAny);
    } else if (n.component === 'CONDITION') add(n, depth, W.onlyIf, condition(n));
    else add(n, depth, W.then, action(n.type, n.value));
    for (const c of n.conditions ?? []) add(c, depth + 1, W.onlyIf, condition(c));
    inside(n.children, depth + 1);
  };
  add(l.trigger, 0, W.when, trigger(l.trigger));
  for (const c of l.trigger.conditions ?? []) add(c, 1, W.onlyIf, condition(c));
  inside(l.components, 0);
  return out;
}
