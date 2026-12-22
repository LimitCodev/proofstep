// src/actions/reply.ts - the parts every tool answer shares, and the wrapper that turns failures into data.
import { createHash } from 'node:crypto';
import type { Explained, Node } from '../../shared/contracts';
import { toLogic, type RuleJson } from '../../shared/envelope';
import type { ActionError } from '../../shared/tool-contracts';
import { explain, version } from '../adapt';
import { VERIFY_BUDGET } from '../budgets';
import { codeOf } from '../validate';
import { Fail, HINT, PAGE } from './input';
import { MAX_LIST, type Clean } from './text';

const MAX_REPLY_BYTES = 100_000;

function countNodes(rule: RuleJson): number {
  let n = 0;
  const todo: unknown[] = [rule.trigger, ...rule.components];
  while (todo.length) {
    const x = todo.pop() as Node | null; n++;
    for (const kids of [x?.children, x?.conditions]) if (Array.isArray(kids)) todo.push(...kids);
  }
  return n;
}
export const base = (rule: RuleJson, clean: Clean, ...seen: Explained[]) => {
  const unsupported = [...new Map(seen.flatMap((e) => e.opaque).map((o) => [`${o.id} ${o.type}`, { id: clean(o.id, 80), type: clean(o.type, 80) }])).values()];
  return { components_seen: countNodes(rule), unsupported: unsupported.slice(0, MAX_LIST), engine: version().engine };
};
export const cost = (rule: RuleJson): Explained => explain(toLogic(rule), { budget: VERIFY_BUDGET });
/** Over what the engine compared, unmasked: marks change on every run. A fingerprint to compare, not a signature. */
export const certificate = (before: RuleJson, after: RuleJson): string =>
  createHash('sha256').update(`${JSON.stringify(toLogic(before))}\0${JSON.stringify(toLogic(after))}\0${version().engine}`).digest('hex');

export function action<T extends object>(name: string, run: (args: Record<string, unknown>) => T) {
  return (args: unknown): T | ActionError => {
    try {
      const out = run((args ?? {}) as Record<string, unknown>);
      if (Buffer.byteLength(JSON.stringify(out)) > MAX_REPLY_BYTES) throw new Fail('TOO_LARGE', `The answer is too long for a chat. Use ${PAGE} for this rule.`);
      console.info(JSON.stringify({ name, ok: true, ...('verdict' in out && { verdict: out.verdict }) })); // never the rule
      return out;
    } catch (e) {
      const error = e instanceof Fail ? e.code : codeOf(e);
      console.error(JSON.stringify({ name, error }));
      return { error, hint: e instanceof Fail ? e.hint : HINT[error] };
    }
  };
}
