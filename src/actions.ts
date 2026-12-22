// src/actions.ts - the tools Rovo and external MCP clients call. Text in, flat JSON out; Jira is never contacted.
import type { Cost, PathCost } from '../shared/contracts';
import { fromLogic, isRule, parseExport, toLogic, wrap } from '../shared/envelope';
import type { ExplainCostOut, OptimizeRuleOut, VerifyRuleOut } from '../shared/tool-contracts';
import { Fail, PAGE, read } from './actions/input';
import { prove } from './actions/prove';
import { action, base, certificate, cost } from './actions/reply';
import { cleaner, MAX_LIST, steps, tidyWitness } from './actions/text';
import { analyzeOne } from './adapt';
import { ANALYZE_BUDGET, ROUNDED } from './budgets';
import { hasRoundedNumber } from './validate';

export const verifyRule = action<VerifyRuleOut>('verify_rule', (args) => {
  const a = read(args, 'original_rule'), b = read(args, 'candidate_rule');
  const proof = prove(a, b), clean = cleaner(a.rule, b.rule), ca = cost(a.rule), cb = cost(b.rule);
  const common = { steps: { original: steps(ca.cost), candidate: steps(cb.cost) }, ...base(a.rule, clean, ca, cb) };
  if (proof.verdict === 'proven') return { verdict: 'proven', summary: `Same result in our model of Jira. Steps: ${common.steps.original} before, ${common.steps.candidate} after.`,
    ...common, assumptions: proof.assumptions, cases_checked: proof.cases, certificate: certificate(a.rule, b.rule) };
  if (proof.verdict === 'refuted') {
    const w = tidyWitness(proof.witness, clean);
    const when = w.given.map((g) => `${g.name} = ${g.value}`).join(', ');
    return { verdict: 'refuted', summary: clean(`Not the same.${when && ` When ${when}:`} the original does: ${w.before.join('; ')}. The candidate does: ${w.after.join('; ')}.`, 600),
      counterexample: w, ...common, assumptions: [] };
  }
  return { verdict: 'unknown', summary: `Can't tell: ${clean(proof.detail)}. Keep the original rule.`, reason: proof.reason, ...common, assumptions: [] };
});

export const explainCost = action<ExplainCostOut>('explain_cost', (args) => {
  const { rule } = read(args, 'rule'), runs = args.monthly_runs ?? undefined;
  if (runs !== undefined && !(Number.isSafeInteger(runs) && (runs as number) >= 0 && (runs as number) <= 1e9))
    throw new Fail('INVALID_INPUT', 'monthly_runs: send a whole number from 0 to 1000000000, or leave it out. Never guess it.');
  const e = cost(rule), clean = cleaner(rule), c = e.cost;
  const billed = (c?.byComponent ?? []).filter((x) => x.steps);
  const [trigger, ...rest] = billed;               // the trigger always comes first, and nobody can remove it
  const top = [...rest.filter((x) => x.perItem), ...rest.filter((x) => !x.perItem), ...(trigger ? [trigger] : [])].slice(0, 5);
  const each = !!c && (c.cheapest.perItem > 0 || c.dearest.perItem > 0);
  const total = (p: PathCost) => (p.base + p.perItem) * (runs as number);
  return {
    steps_per_run: steps(c),
    free_when: c?.free ? 'A condition stops the run before any action.' : null,
    top_components: top.map((x) => ({ id: clean(x.id, 80), type: clean(x.type, 80),
      why: x.perItem ? '1 step for every item the branch selects' : x === trigger ? '1 step to start a run that performs an action' : `1 step${x.note ? `, ${x.note}` : ' each time it is reached'}` })),
    ...(c && runs !== undefined && { monthly: { runs: runs as number, min_steps: c.free ? 0 : total(c.cheapest), max_steps: total(c.dearest), extra_steps_price_usd_per_1000: 0.5 as const } }),
    assumptions: !c ? [] : [
      `Steps counted with the pricing model of ${c.pricingModel}.`,
      ...(c.free ? ['Runs that perform no action are not billed.'] : []),
      ...(each && runs !== undefined ? ['Monthly numbers assume each branch selects 1 item. More items cost more.'] : []),
      ...(c.atLeast ? ['A component we do not know may bill more than 1 step.'] : []),
    ],
    ...base(rule, clean, e),
  };
});

export const optimizeRule = action<OptimizeRuleOut>('optimize_rule', (args) => {
  const input = read(args, 'rule'), { text, parsed, rule } = input, clean = cleaner(rule);
  const e = cost(rule), original = steps(e.cost), common = base(rule, clean, e);
  const keep = (summary: string, refused: OptimizeRuleOut['refused'] = []): OptimizeRuleOut =>
    ({ changed: false, summary, steps: { original, optimized: original }, rewrites: [], refused, next: 'Keep the original rule.', ...common, rule: text });
  if (input.repaired) return keep(`Not changed: the chat changed the quotes in this JSON. Open the export in ${PAGE}.`);
  if (hasRoundedNumber(parsed.root)) return keep(`Not changed: ${ROUNDED.detail}.`);

  const r = analyzeOne(0, toLogic(rule), { budget: ANALYZE_BUDGET });
  const refused = r.refused.slice(0, MAX_LIST).map((x) => ({ id: x.id, why: x.proof.verdict === 'refuted' ? 'It would change what the rule does.' : clean(x.proof.detail) }));
  if (r.outcome === 'not_analyzed') return keep(`Not changed: ${r.proof?.verdict === 'unknown' ? clean(r.proof.detail) : 'the rule is not supported'}.`, refused);
  if (r.outcome === 'already_minimal') return keep('Not changed: none of the rewrites we know saves steps here.', refused);
  if (r.outcome !== 'optimized' || !r.logic) return keep('Not changed: a shorter version exists, but it was not proven to do the same.', refused);

  // What gets checked is the text we hand back, read again from scratch, not the engine's own claim.
  const rewritten = JSON.stringify(wrap(parsed, [fromLogic(rule, r.logic)]));
  const again = parseExport(rewritten), out = again.ok ? again.rules[0] : undefined;
  const proof = again.ok && isRule(out) ? prove(input, { text: rewritten, parsed: again, rule: out }) : undefined;
  if (!isRule(out) || proof?.verdict !== 'proven') return keep('Not changed: the shorter version did not pass the final check.', refused);

  const optimized = steps(cost(out).cost);
  return {
    changed: true, summary: `Same result in our model of Jira. Steps: ${original} before, ${optimized} after.`, steps: { original, optimized },
    rewrites: r.rewrites.map((x) => ({ id: x.id, saves: steps({ cheapest: x.saves, dearest: x.saves } as Cost) })), refused,
    certificate: certificate(rule, out),
    next: `${rewritten.includes('~hidden:') ? 'Put the secrets back where ~hidden:n~ appears. ' : ''}A person imports it: System > Automation flows > More actions (…) > Import flows. It arrives turned off. Turn off the original before turning it on.`,
    ...common, rule: rewritten,
  };
});
