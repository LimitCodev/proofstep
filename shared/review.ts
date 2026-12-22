// shared/review.ts - risks of running a rule in production, read from its text. Fixed checks: no language model, nothing sent anywhere.
import type { Node } from './contracts';
import { isObj, type RuleJson } from './envelope';
import { mayLoop } from './review-loop';
import { bySeverity, type FindingCode } from './review-text';
import { secretSpans, SMART } from './tokens';

/** Where a risk is. Never carries the text itself: it may be a secret. `id` is "" for the whole rule. */
export interface Finding { code: FindingCode; id: string; type: string }

/** Smart values that anyone who writes in Jira, a form or a web request can fill. */
const OUTSIDE = /\b(?:summary|description|environment|comments?|body|webhookData|webResponses?|webhookResponses?|forms?)\b/i;
const MARKED = /^(?:~hidden:|SECRET_\d+$|<[^>]*>$|\*+$)/; // a placeholder, not a secret

function* strings(v: unknown): Generator<string> {
  if (typeof v === 'string') yield v;
  else if (Array.isArray(v) || isObj(v)) for (const x of Object.values(v)) yield* strings(x);
}
const smart = (v: unknown): string[] => [...strings(v)].flatMap((s) => s.match(SMART) ?? []);
/** A token that is only a smart value, such as {{secret}}, is a reference: nothing is written in the rule. */
const holdsSecret = (v: unknown): boolean => [...strings(v)].some((s) =>
  secretSpans(s).some(([from, to]) => { const t = s.slice(from, to); return !MARKED.test(t) && t.replace(SMART, '').replace(/^(?:Bearer|Basic)\s*/i, '').trim().length > 2; }));

function* nodes(list: unknown): Generator<Node> {
  for (const n of Array.isArray(list) ? list : []) {
    if (!isObj(n)) continue;
    yield n as unknown as Node;
    yield* nodes(n.children); yield* nodes(n.conditions);
  }
}

export function review(rule: RuleJson): Finding[] {
  const out: Finding[] = [];
  const all = [...nodes([rule.trigger, ...rule.components])];
  for (const n of all) {
    const type = String(n.type ?? ''), v = isObj(n.value) ? n.value : {};
    const add = (code: FindingCode) => out.push({ code, id: String(n.id ?? ''), type });
    if (holdsSecret(n.value)) add('SECRET_IN_TEXT');
    if (n.component === 'ACTION' && /^rovo\./.test(type)) {
      if (smart(v).some((s) => OUTSIDE.test(s))) add('UNTRUSTED_TEXT_TO_AI');
      if (v.allowAgentToExecuteActions === true) add('AI_CAN_ACT');
    }
    if (n.component === 'ACTION' && /\bdelete\b/i.test(type)) add('DELETES_DATA');
    if (type === 'jira.issue.outgoing.webhook') add('SENDS_DATA_OUT');
    if (n === rule.trigger && type === 'jira.incoming.webhook') add('OPEN_ENTRY_POINT');
  }
  const again = rule.canOtherRuleTrigger === true ? all.find((n) => n.component === 'ACTION' && mayLoop(rule.trigger, n)) : undefined;
  if (again) out.push({ code: 'MAY_LOOP', id: String(again.id ?? ''), type: String(again.type) });
  if (rule.notifyOnError === 'NEVER') out.push({ code: 'SILENT_FAILURE', id: '', type: '' });
  return out.sort((a, b) => bySeverity(a.code, b.code));
}

/** Risks of `after` that `before` did not have, or has fewer times. */
export function added(before: Finding[], after: Finding[]): Finding[] {
  const left = new Map<FindingCode, number>();
  for (const f of before) left.set(f.code, (left.get(f.code) ?? 0) + 1);
  return after.filter((f) => { const n = left.get(f.code) ?? 0; left.set(f.code, n - 1); return n <= 0; });
}
