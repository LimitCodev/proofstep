// src/actions/review-rule.ts - the tool that lists what could go wrong with one rule in production.
import { review } from '../../shared/review';
import { FINDING, REVIEW_LIMIT } from '../../shared/review-text';
import type { ReviewRuleOut } from '../../shared/tool-contracts';
import { read } from './input';
import { action, base, cost } from './reply';
import { cleaner, MAX_LIST } from './text';

export const reviewRule = action<ReviewRuleOut>('review_rule', (args) => {
  const { rule } = read(args, 'rule'), clean = cleaner(rule), found = review(rule);
  const count = (s: string) => found.filter((f) => FINDING[f.code].severity === s).length;
  return {
    summary: found.length ? `${found.length} to look at: ${count('high')} high, ${count('medium')} medium, ${count('low')} low.` : 'None of the risks we look for.',
    findings: found.slice(0, MAX_LIST).map((f) => ({ code: f.code, ...FINDING[f.code], component: { id: clean(f.id, 80), type: clean(f.type, 80) } })),
    checked_for: Object.values(FINDING).map((x) => x.title), limits: REVIEW_LIMIT,
    ...base(rule, clean, cost(rule)),
  };
});
