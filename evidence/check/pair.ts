// evidence/check/pair.ts - everything we check about one pair of rules. run.ts and the tests share it.
import type { Logic } from '../../shared/contracts';
import { analyzeOne, explain, verify } from '../../src/adapt';
import { makePair } from '../generate/edits';
import { canon, hash } from '../interpreter/hash';
import type { Outcome, Reading, World } from '../interpreter/types';
import { difference, done } from './compare';
import { comparable, total, within } from './cost';
import { BUDGET, type Problem, type Report } from './report';
import { replay } from './witness';

const start = (x: Logic) => canon({ ...x.trigger, conditions: null });
export function checkPair(seed: number, worlds: number, out: Report): void {
  const { before, after, edits } = makePair(seed), quietSite = seed % 2 === 0, o = { quietSite, budget: BUDGET }, n = out.counts;
  const add = (k: string, by = 1) => { n[k] = (n[k] ?? 0) + by; };
  const problem = (kind: Problem['kind'], detail: string, more: Partial<Problem> = {}) => { if (!out.problems.some((p) => p.seed === seed && p.kind === kind)) out.problems.push({ kind, seed, detail, before, after, quietSite, ...more }); };
  const v = verify(before, after, o), text = JSON.stringify(v);
  add('pairs'); add(v.verdict === 'unknown' ? `unknown: ${v.reason}` : v.verdict);
  if (JSON.stringify(verify(before, after, o)) !== text) problem('NOT DETERMINISTIC', text);
  const back = verify(after, before, o).verdict;     // the search for a counterexample is bounded, so one direction may give up
  if (back !== v.verdict) { if ([back, v.verdict].includes('unknown')) add('unknown in one direction only'); else problem('NOT SYMMETRIC', `${v.verdict} one way, ${back} the other`); }
  const self = verify(before, before, o).verdict; add(`rule against itself: ${self}`); if (self === 'refuted') problem('SELF REFUTED', edits.join(', '));

  // The documentation does not say how a scheduled search is billed per item, so those runs are left out of the cost check.
  const costs = [explain(before, o).cost, explain(after, o).cost], scheduled = [before, after].some((x) => x.trigger.type === 'jira.jql.scheduled');
  const bill = (w: World, reading: Reading, a: Outcome, b: Outcome) => { if (!scheduled) (v.verdict === 'proven' ? [a, b] : [a]).forEach((x, i) => {
    const c = costs[i]; if (!c) return; if (!comparable(x)) { add('billed runs not compared, a branch without exactly one item'); return; } add('billed runs checked');
    if (!within(c, x)) problem('WRONG COST', `interpreter ${JSON.stringify(x.steps)}, engine ${JSON.stringify([c.cheapest, c.dearest, c.free])}`, { before: i ? after : before, after: undefined, world: w, reading });
  }); };
  if (v.verdict === 'proven') {
    let acts = false;
    const d = difference(before, after, quietSite, seed, worlds, v.assumptions, n, (w, r, a, b) => { acts ||= a.effects.length > 0; bill(w, r, a, b); });
    // A scheduled search is executed, so only other triggers need comparing, and only when the rule does something.
    if (acts && !scheduled && start(before) !== start(after)) problem('FALSE PROVEN', 'different triggers');
    if (d === 'unsupported') add('proven, not executable here');
    else { add('proven, executed'); if (d) problem('FALSE PROVEN', `${edits.join(', ')}\n  before: ${done(d.a)}\n  after:  ${done(d.b)}`, { world: d.world, reading: d.reading }); }
  } else {
    difference(before, before, quietSite, seed, Math.min(4, worlds), [], undefined, bill);
    if (v.verdict === 'refuted') { const k = replay(before, after, v.witness, quietSite, seed); add(`refuted: ${k}`); if (k === 'not confirmed') out.unconfirmed.push(seed); }
  }

  const best = analyzeOne(0, before, o);
  if (best.outcome !== 'optimized' || !best.logic) return;
  add('optimised rules');
  const ruleIds = String(best.rewrites.map((x) => x.id));
  const cheaper = (world: World, reading: Reading, a: Outcome, b: Outcome) => {
    if (total(b) > total(a) || b.steps.blockwise > a.steps.blockwise) problem('DEARER REWRITE', `${ruleIds}: ${JSON.stringify(a.steps)} became ${JSON.stringify(b.steps)}`, { after: best.logic, world, reading });
  };
  const d = difference(before, best.logic, quietSite, hash(seed, 'best'), Math.ceil(worlds / 2), best.proof?.verdict === 'proven' ? best.proof.assumptions : [], n, cheaper);
  if (d && d !== 'unsupported') problem('UNSOUND REWRITE', `${ruleIds}\n  before: ${done(d.a)}\n  after:  ${done(d.b)}`, { after: best.logic, world: d.world, reading: d.reading });
}
