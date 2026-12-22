// The situation of a counterexample: one fact about the work item at a time.
import type { Logic, Witness } from '../../../../shared/contracts';
import { words as W } from '../copy/words';
import { cap, component, field, val, type Obj } from './names';

/** Every value the rules compare a field with, or null when we can't be sure we saw them all. */
function literals(name: string, logics: Logic[]): string[] | null {
  const found = new Set<string>(), id = name.replace(/[^\w]/g, '\\$&'), one = String.raw`(?:"[^"]*"|'[^']*'|[\w.-]+)`;
  let sure = true;
  const jql = (q: string) => {
    if (q.length > 2000) { sure = false; return; } // rule text is untrusted: keep the work small
    const uses = q.replace(/"[^"]*"|'[^']*'/g, '""').match(new RegExp(String.raw`(?<![\w.])${id}(?![\w.])`, 'gi'))?.length ?? 0;
    const known = [...q.matchAll(new RegExp(String.raw`(?<![\w."'])${id}\s*(?:!?=\s*(${one})|(?:not\s+)?in\s*\(\s*(${one}(?:\s*,\s*${one})*)\s*\))`, 'gi'))];
    if (uses !== known.length) sure = false;
    for (const m of known) for (const x of (m[1] ?? m[2] ?? '').match(new RegExp(one, 'g')) ?? []) found.add(x.replace(/^["']|["']$/g, ''));
  };
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!x || typeof x !== 'object') return;
    const o = x as Obj, c = o.type === 'jira.issue.condition' && o.value?.selectedField?.value === name ? String(o.value.comparison) : '';
    if (c === 'EQUALS' || c === 'NOT_EQUAL') found.add(val(o.value.compareValue)); else if (c && !/EMPTY$/.test(c)) sure = false;
    for (const [k, y] of Object.entries(o))
      if (typeof y === 'string' && (/jql$/i.test(k) || (k === 'value' && o.type === 'jira.jql.condition'))) jql(y); else walk(y);
  };
  logics.forEach((l) => walk([l.trigger, l.components]));
  return sure && found.size && found.size <= 6 ? [...found] : null;
}

export function fact(g: Witness['given'][number], logics: Logic[]): string {
  // "priority (at first, as JQL sees it)": the engine adds the moment when one field is read twice
  const [, name = g.name, moment = ''] = /^([\w.]+(?: is empty)?)( \([^()]*\))$/.exec(g.name) ?? [];
  let m: RegExpExecArray | null;
  if (g.value === 'true' || g.value === 'false') {
    const yes = g.value === 'true';
    if ((m = /^(.*) is empty$/s.exec(name))) return cap((yes ? W.isEmpty : W.isntEmpty)(field(m[1]!))) + moment;
    if ((m = /^JQL: (.*)$/s.exec(name))) return (yes ? W.matches : W.noMatch)(m[1]!);
    if ((m = /^(.*) equals (.*)$/s.exec(name))) return cap((yes ? W.equal : W.notEqual)(m[1]!, m[2]!));
    return cap((yes ? W.yes : W.no)(name.replace(/^(?:\w+\.)+[\w:-]+/, component)));
  }
  const f = cap(field(name));
  if (g.value === 'empty') return W.isEmpty(f) + moment;
  if (g.value !== 'any other value') return W.is(f, g.value.replace(/^"(.*)"$/s, '$1')) + moment;
  const lits = literals(name, logics);
  return (lits ? W.isnt(f, lits.join(W.or)) : W.otherValue(f)) + moment;
}
