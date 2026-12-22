// shared/review-loop.ts - can this action start the rule's own trigger? Conditions are not read, so the answer is "may".
import type { Node } from './contracts';
import { isObj, type Obj } from './envelope';

const EVENT = 'jira.issue.event.trigger:';
/** Trigger -> actions that cause that event. */
const CAUSES: Record<string, string[]> = {
  [`${EVENT}created`]: ['jira.issue.create', 'jira.issue.clone'],
  [`${EVENT}transitioned`]: ['jira.issue.transition'],
  [`${EVENT}commented`]: ['jira.issue.comment'],
  [`${EVENT}assigned`]: ['jira.issue.assign'],
  [`${EVENT}edited`]: ['jira.issue.edit'],
  [`${EVENT}updated`]: ['jira.issue.edit', 'jira.issue.transition', 'jira.issue.assign'],
  'jira.issue.field.changed': ['jira.issue.edit', 'jira.issue.transition', 'jira.issue.assign'],
};
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const low = (v: unknown): string => String(v ?? '').toLowerCase();

export function mayLoop(trigger: Node, action: Node): boolean {
  if (!Object.hasOwn(CAUSES, trigger.type) || !CAUSES[trigger.type]!.includes(action.type)) return false;
  const t = isObj(trigger.value) ? trigger.value : {}, a = isObj(action.value) ? action.value : {};
  if (trigger.type === `${EVENT}transitioned`) {
    // The same kind of name on both sides and no match: this action never reaches a status that the trigger listens to.
    const to = list(t.toStatus), dest = isObj(a.destinationStatus) ? a.destinationStatus : null;
    return !to.length || !dest || to.some((s) => s.type !== dest.type || low(s.value) === low(dest.value) || low(dest.value).includes('{{'));
  }
  if (trigger.type === 'jira.issue.field.changed') {
    const only = { 'jira.issue.transition': 'status', 'jira.issue.assign': 'assignee' }[action.type];
    if (only) return !list(t.fields).length || list(t.fields).some((f) => low(f.value) === only);
    const watched = list(t.fields).map((f) => low(f.value)), set = list(a.operations).map((o) => (isObj(o.field) ? low(o.field.value) : ''));
    return !watched.length || !!a.advancedFields || set.some((f) => watched.includes(f));
  }
  return true;
}
