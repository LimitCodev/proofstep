// cli/compare.ts - compares two export files rule by rule, with the same checker as the app.
import { parseExport, isRule, type Parsed, type RuleJson } from '../shared/envelope';
import { added, review, type Finding } from '../shared/review';
import { prove } from '../src/actions/prove';
import { cleaner } from '../src/actions/text';
import { guard, repeatsKey } from '../src/validate';
import { LIMITS } from '../shared/contracts';

/** `added`, `removed` and `switched` are not judged by the checker: a person has to look. */
export type Status = 'same' | 'different' | 'unknown' | 'added' | 'removed' | 'switched';
export interface Row { name: string; status: Status; detail: string; risks: Finding[] }
export class BadFile extends Error {}
export type Good = Extract<Parsed, { ok: true }>;

export function readFile(name: string, text: string): Good {
  if (Buffer.byteLength(text) > LIMITS.fileBytes) throw new BadFile(`${name}: larger than 5 MB`);
  const p = parseExport(text);
  if (!p.ok) throw new BadFile(`${name}: ${p.code === 'NOT_JSON' ? 'not complete JSON' : 'not a Jira Automation export'}`);
  if (!p.rules.every(isRule)) throw new BadFile(`${name}: an entry of "rules" is not a rule`);
  try { guard(p.root, LIMITS.fileBytes); } catch { throw new BadFile(`${name}: nested too deeply, or uses a reserved key`); }
  if (repeatsKey(text, p.root)) throw new BadFile(`${name}: the same key appears twice in one object`);
  return p;
}

const idOf = (r: RuleJson) => String(r.idUuid ?? r.id ?? '');
const nameOf = (r: RuleJson) => String(r.name ?? '');
/** By id first. An imported copy gets a new id, so then by name, only when exactly one rule on each side has it. */
function match(before: RuleJson[], after: RuleJson[]): [RuleJson | undefined, RuleJson | undefined][] {
  if (before.length === 1 && after.length === 1) return [[before[0], after[0]]];
  const left = new Set(after), pairs = new Map<RuleJson, RuleJson>();
  for (const [key, open] of [[idOf, before], [nameOf, before]] as const) {
    const once = (list: RuleJson[], k: string) => list.filter((r) => key(r) === k).length === 1;
    for (const a of open) {
      const k = key(a);
      if (pairs.has(a) || !k || !once(before, k)) continue;
      const free = [...left].filter((b) => key(b) === k);
      if (free.length === 1) { pairs.set(a, free[0]!); left.delete(free[0]!); }
    }
  }
  return [...before.map((a): [RuleJson, RuleJson | undefined] => [a, pairs.get(a)]), ...[...left].map((b): [undefined, RuleJson] => [undefined, b])];
}

function judge(a: RuleJson, b: RuleJson, x: Good, y: Good): [Status, string] {
  const clean = cleaner(a, b), one = (p: Good, rule: RuleJson) => ({ text: '', parsed: { ...p, rules: [rule], root: { ...p.root, rules: [rule] } } as Good, rule });
  const proof = prove(one(x, a), one(y, b));
  if (proof.verdict === 'unknown') return ['unknown', clean(proof.detail)];
  if (proof.verdict === 'refuted') {
    const { given, before, after } = proof.witness, when = given.map((g) => `${g.name} = ${g.value}`).join(', ');
    return ['different', clean(`${when ? `When ${when}: ` : ''}before, ${before.join('; ')}. After, ${after.join('; ')}.`, 600)];
  }
  if (a.state !== b.state) return ['switched', `Same steps, but the state went from ${clean(String(a.state))} to ${clean(String(b.state))}.`];
  return ['same', `No difference in ${proof.cases} cases.`];
}

export function compare(x: Good, y: Good): Row[] {
  const safe = (rule: RuleJson, risks: Finding[]) => { const clean = cleaner(rule); return risks.map((f) => ({ ...f, id: clean(f.id, 80), type: clean(f.type, 80) })); };
  return match(x.rules, y.rules).map(([a, b]) => {
    const name = cleaner((b ?? a)!)(nameOf((b ?? a)!) || 'Rule without a name', 120);
    if (!b) return { name, status: 'removed', detail: 'This rule is no longer in the file.', risks: [] };
    if (!a) return { name, status: 'added', detail: 'New rule. There is nothing to compare it with.', risks: safe(b, review(b)) };
    const [status, detail] = judge(a, b, x, y);
    return { name, status, detail, risks: safe(b, added(review(a), review(b))) };
  });
}
/** 0: every rule does the same. 1: something changed. 2: we can't tell. The worst one wins. */
export const exitCode = (rows: Row[]): 0 | 1 | 2 => rows.some((r) => r.status === 'unknown') ? 2 : rows.some((r) => r.status !== 'same') ? 1 : 0;
