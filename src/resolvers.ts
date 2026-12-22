// src/resolvers.ts - what the interface can call. Every answer is a Reply: expected errors travel as data.
import type { Logic, Proof, Reply, Resolvers, RuleResult } from '../shared/contracts';
import { analyzeOne, explain, verify, version } from './adapt';
import { backend, EngineUnavailable } from './engine';
import { analyzeInput, Bad, codeOf, explainInput, hasRoundedNumber, healthInput, verifyInput } from './validate';

export const VERIFY_BUDGET = 300_000;              // cases per rule. Slowest rule tried: 0.4 s with Wasm, 2.1 s with asm.js
export const ANALYZE_BUDGET = 100_000;             // spent once per rewrite tried. Slowest rule tried: 0.6 s and 3.4 s
const SOFT_LIMIT_MS = 12_000;                      // the function dies at 25 s and would lose the whole batch

export const ROUNDED = { verdict: 'unknown', reason: 'UNSUPPORTED_VALUE', detail: 'a number is too large to compare exactly' } as const satisfies Proof;

function analyzeSafely(ref: number, logic: Logic): RuleResult {
  if (hasRoundedNumber(logic)) return { ref, outcome: 'not_analyzed', rewrites: [], refused: [], skipped: [], opaque: [], warnings: [], proof: ROUNDED };
  return analyzeOne(ref, logic, { budget: ANALYZE_BUDGET });
}
function verifySafely(before: Logic, after: Logic): Proof {
  if (hasRoundedNumber([before, after])) return ROUNDED;
  try { return verify(before, after, { budget: VERIFY_BUDGET }); } catch (e) {
    if (e instanceof EngineUnavailable) throw e;
    const error = codeOf(e);
    if (error !== 'NOT_A_RULE') console.error(JSON.stringify({ name: 'verify', error })); // the batch still answers ok
    return { verdict: 'unknown', reason: 'UNSUPPORTED_COMPONENT', detail: error === 'NOT_A_RULE' ? 'not a rule' : 'the checker crashed on this rule' };
  }
}

type Out<K extends keyof Resolvers> = Extract<Resolvers[K]['out'], { ok: true }>['data'];

/** `now` is a parameter so tests can move the clock. */
export function handlers(now: () => number = Date.now) {
  const answer = <T>(name: keyof Resolvers, run: (input: unknown) => T) => (req: { payload?: unknown }): Reply<T> => {
    const start = now();
    try {
      const data = run(req.payload), engine = version().engine, ms = now() - start;
      console.log(JSON.stringify({ name, ms, backend }));      // never the input: rules belong to the customer
      return { ok: true, data, engine, ms };
    } catch (e) {
      const error = codeOf(e);
      console.error(JSON.stringify({ name, error }));
      return { ok: false, error, ...(e instanceof Bad && e.ref !== undefined && { ref: e.ref }) };
    }
  };
  /** At least one item is always done, so sending `deferred` again always ends. */
  const untilLimit = <I extends { ref: number }, R>(all: I[], run: (item: I) => R) => {
    const start = now(), results: R[] = [], deferred: number[] = [];
    for (const item of all) {
      if (results.length && now() - start >= SOFT_LIMIT_MS) deferred.push(item.ref);
      else results.push(run(item));
    }
    return { results, deferred };
  };
  return {
    analyzeBatch: answer<Out<'analyzeBatch'>>('analyzeBatch', (p) => untilLimit(analyzeInput(p), (i) => analyzeSafely(i.ref, i.logic))),
    verifyBatch: answer<Out<'verifyBatch'>>('verifyBatch', (p) => untilLimit(verifyInput(p), (i) => ({ ref: i.ref, proof: verifySafely(i.before, i.after) }))),
    explain: answer<Out<'explain'>>('explain', (p) => explain(explainInput(p), { budget: VERIFY_BUDGET })),
    health: answer<Out<'health'>>('health', (p) => {
      healthInput(p);
      const start = now(); version();
      return { firstCallMs: now() - start, backend, node: process.version, arch: process.arch };
    }),
  };
}
