// evidence/check/cost.ts - holds the billed steps of a run against the range the engine gives.
import type { Cost, PathCost } from '../../shared/contracts';
import type { Outcome } from '../interpreter/types';

export const total = (x: Outcome) => x.steps.base + x.steps.items.flat().reduce((p, q) => p + q, 0);
/** The engine picks its cheapest and dearest path for one item per branch, so only those runs can be held against it. */
export const comparable = (x: Outcome) => total(x) === 0 || x.steps.items.every((l) => l.length === 1);
export const within = (c: Cost, x: Outcome): boolean => {
  const at = (p: PathCost) => p.base + p.perItem * (x.steps.items.length ? 1 : 0);
  return total(x) === 0 ? c.free : total(x) >= at(c.cheapest) && total(x) <= at(c.dearest);
};
