// src/adapt.ts - the engine already answers in the shapes of contracts.ts, so this only types the calls and catches crashes.
import type { EngineIn, EngineOut, EngineResult, Explained, Logic, Proof, RuleResult } from '../shared/contracts';
import { engine, EngineCrash } from './engine';

export class NotARule extends Error {}
function call<K extends keyof EngineResult>(input: Extract<EngineIn, { op: K }>): EngineResult[K] {
  const out = engine<EngineOut<EngineResult[K]>>(input);
  if (!out.ok) throw new NotARule(out.error);
  return out.result;
}
export interface Options { budget?: number; quietSite?: boolean }

export const version = () => call({ op: 'version' });
export const explain = (logic: Logic, o: { budget?: number } = {}): Explained => call({ op: 'explain', logic, ...o });
/** `before` and `after` must come from pair() in envelope.ts; if it returned `stop`, answer with that and skip this. */
export const verify = (before: Logic, after: Logic, o: Options = {}): Proof => call({ op: 'verify', before, after, ...o });
/** One rule that crashes or is not a rule must not take the batch down. */
export function analyzeOne(ref: number, logic: Logic, o: Options = {}): RuleResult {
  try { return { ref, ...call({ op: 'analyze', logic, ...o }) }; } catch (e) {
    const detail = e instanceof EngineCrash ? 'the checker crashed on this rule' : e instanceof NotARule ? 'not a rule' : null;
    if (!detail) throw e;
    if (e instanceof EngineCrash) console.error(JSON.stringify({ name: 'analyze', error: 'ENGINE_CRASH' })); // the batch still answers ok
    return { ref, outcome: 'not_analyzed', rewrites: [], refused: [], skipped: [], opaque: [], warnings: [],
      proof: { verdict: 'unknown', reason: 'UNSUPPORTED_COMPONENT', detail } };
  }
}
