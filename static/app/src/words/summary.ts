// Why there is no answer, and what a run costs.
import type { Cost, Logic, Node, PathCost, Proof } from '../../../../shared/contracts';
import { reason } from '../copy/proof';
import { words as W } from '../copy/words';
import { cap, component, hide } from './names';

export function why(p: Extract<Proof, { verdict: 'unknown' }>, logics: Logic[]): { text: string; note: string } {
  let name = '';
  const find = (n: Node) => { if (n.id === p.componentId) name = component(n.type); n.conditions?.forEach(find); n.children?.forEach(find); };
  if (p.componentId) for (const l of logics) [l.trigger, ...l.components].forEach(find);
  if (!name && p.componentId?.includes('.')) name = component(p.componentId);
  const detail = hide(cap(p.detail));
  // The engine says TIME_DEPENDENT for any value read at another moment; the fixed text is only about the clock.
  if (p.reason === 'TIME_DEPENDENT' && detail && !detail.startsWith('Both versions read')) return { text: `${detail}.`, note: '' };
  return { text: reason[p.reason](name), note: detail };
}

export function cost(c: Cost | null | undefined): string {
  if (!c) return W.noCost;
  const one = (p: PathCost) => (p.perItem ? W.perItem(p.base, p.perItem) : String(p.base)), lo = one(c.cheapest), hi = one(c.dearest);
  const t = lo === hi ? hi : W.range(lo, hi);
  return c.atLeast ? W.atLeast(t) : t;
}
