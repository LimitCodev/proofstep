// shared/review.ts - risks of running a rule in production, read from its text. Fixed checks: no language model, nothing sent anywhere.
import type { Node } from './contracts';
import { isObj, type RuleJson } from './envelope';
import { mayLoop } from './review-loop';
import { bySeverity, type FindingCode } from './review-text';
import { isSecretKey, secretSpans, SMART } from './tokens';

/** Where a risk is. Never carries the text itself: it may be a secret. `id` is "" for the whole rule. */
export interface Finding { code: FindingCode; id: string; type: string }

/** Smart values that anyone who writes in Jira, a form or a web request can fill. */
const OUTSIDE = /\b(?:summary|description|environment|comments?|body|webhookData|webResponses?|webhookResponses?|forms?|title|message|branch\.name|lookupIssues(?=\s*\}\}))\b/i;
/** Counts, a status code and account ids: nobody can write a sentence there. Only at the end, and only for these names. */
const COUNTED = /\b(?:comments?\.size|(?:summary|description|title|message)\.length|web(?:hook)?Responses?\.status|comments?(?:\.(?:first|last))?\.author\.accountId)(?=\s*\}\})/i;
const MARKED = /^(?:(?:required|none|see|ask|expired|unknown|missing|invalid|reset|changed)$|\[[^\]]*\]$|%\w+%$|~hidden:|SECRET_\d+$|<[^>]*>$|\*+$)/; // a placeholder, not a secret

function* strings(v: unknown): Generator<string> {
  if (typeof v === 'string') yield v;
  else if (Array.isArray(v) || isObj(v)) for (const x of Object.values(v)) yield* strings(x);
}
const smart = (v: unknown): string[] => [...strings(v)].flatMap((s) => s.match(SMART) ?? []);
/** Values that are secret because of their name: a `password` key, or a header called Authorization. A plain `url` is not one. */
function* named(v: unknown): Generator<string> {
  if (Array.isArray(v)) for (const x of v) yield* named(x);
  else if (isObj(v)) for (const [k, x] of Object.entries(v)) {
    const label = k === 'value' ? String(v.name ?? v.key ?? '') : k;
    if (typeof x === 'string' && !/url$/i.test(label) && (isSecretKey(label) || /cookie$/i.test(label))) yield x; else yield* named(x);
  }
}
const written = (t: string): boolean => !MARKED.test(t) && t.replace(SMART, '').replace(/^(?:Bearer|Basic)\b\s*/i, '').trim().length > 2;
/** A token that is only a smart value, such as {{secret}}, is a reference: nothing is written in the rule. */
const holdsSecret = (v: unknown): boolean => [...named(v)].some(written) || [...strings(v)].some((s) => secretSpans(s).some(([from, to]) => written(s.slice(from, to))));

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
  const dirty: RegExp[] = []; // variables made from outside text, in document order. Any name: "Résumé text" too
  const outside = (x: unknown) => smart(x).some((s) => OUTSIDE.test(s.replace(COUNTED, '')) || dirty.some((d) => d.test(s.normalize('NFC'))));
  for (const n of all) {
    const type = String(n.type ?? ''), v = isObj(n.value) ? n.value : {};
    const name = type === 'jira.create.variable' ? String((isObj(v.name) ? v.name.value : v.name) ?? '') : '';
    if (name && outside(v.query)) dirty.push(new RegExp(`(?<![.\\p{L}\\p{N}_-])${name.trim().normalize('NFC').replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')}(?![\\p{L}\\p{N}_-])`, 'u'));
    const add = (code: FindingCode) => out.push({ code, id: String(n.id ?? ''), type });
    if (type !== 'jira.incoming.webhook' && (holdsSecret(n.value) || (name && holdsSecret({ [name]: isObj(v.query) ? v.query.value : v.query })))) add('SECRET_IN_TEXT'); // Jira itself puts the token of an incoming webhook there
    if (n.component === 'ACTION' && /^rovo\./.test(type)) {
      if (outside(v)) add('UNTRUSTED_TEXT_TO_AI');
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
