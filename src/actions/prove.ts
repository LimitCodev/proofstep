// src/actions/prove.ts - compares the two rules of a tool call. Anything that could hide a difference gives `unknown`.
import type { Proof } from '../../shared/contracts';
import type { RuleJson } from '../../shared/envelope';
import { pair, sameEnvelope } from '../../shared/same';
import { Vault } from '../../shared/vault';
import { verify } from '../adapt';
import { ROUNDED, VERIFY_BUDGET } from '../budgets';
import { hasRoundedNumber } from '../validate';
import { PAGE, type Input } from './input';

/** Both sides are already here, so the engine compares the real strings. Masking adds nothing here and marks change on every run. */
class NoMask extends Vault { override mask<T>(v: T): T { return v; } }

/** What sits next to the rule, such as `connections`, can also change what it does. */
const besides = ({ root, shape }: Input['parsed']): RuleJson => ({ wrapper: Object.fromEntries(shape === 'rule' ? []
  : Object.entries(root).filter(([k, v]) => !['rule', 'rules', 'cloud'].includes(k) && !(Array.isArray(v) && !v.length))) }) as unknown as RuleJson;

/** Curly quotes inside a text and around it look the same, so a repaired rule may not be the one in Jira. */
const REPAIRED: Proof = { verdict: 'unknown', reason: ROUNDED.reason,
  detail: `the chat changed the quotes in this JSON, so we can't be sure it is the same rule. No difference was found. To prove it, use ${PAGE}` };

export function prove(a: Input, b: Input): Proof {
  const p = pair(a.rule, b.rule, new NoMask());
  if (p.stop) return p.stop;
  const around = sameEnvelope(besides(a.parsed), besides(b.parsed));
  if (!around.same) return { verdict: 'unknown', reason: 'SCOPE_CHANGED', detail: 'what the files carry next to the rule, such as connections, is not the same' };
  if (hasRoundedNumber([a.parsed.root, b.parsed.root])) return ROUNDED;
  const proof = verify(p.before, p.after, { budget: VERIFY_BUDGET });
  return proof.verdict === 'proven' && (a.repaired || b.repaired) ? REPAIRED : proof;
}
