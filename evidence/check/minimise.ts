// evidence/check/minimise.ts - a smaller repro.
import type { Logic, Node } from '../../shared/contracts';
import { verify } from '../../src/adapt';
import { copy } from '../generate/rng';
import { difference } from './compare';
import { BUDGET, type Problem } from './report';

function ids(x: Logic): string[] { const out: string[] = [], walk = (n: Node) => { out.push(String(n.id)); n.conditions?.forEach(walk); n.children?.forEach(walk); }; [...(x.trigger.conditions ?? []), ...x.components].forEach(walk); return out; }
function without(x: Logic, id: string): Logic { const y = copy(x), cut = (l?: Node[] | null) => { if (!l) return; for (let i = l.length; i--;) if (String(l[i].id) === id) l.splice(i, 1); else { cut(l[i].children); cut(l[i].conditions); } }; cut(y.trigger.conditions); cut(y.components); return y; }
export function minimise(p: Problem): Problem {
  let { before, after } = p as { before: Logic; after: Logic }, found = { world: p.world, reading: p.reading };
  for (let again = true; again;) {
    again = false;
    for (const id of new Set([...ids(before), ...ids(after)])) {
      const a = without(before, id), b = without(after, id);
      if (!a.components.length || !b.components.length) continue;
      const v = verify(a, b, { quietSite: p.quietSite, budget: BUDGET }); if (v.verdict !== 'proven') continue;
      const d = difference(a, b, !!p.quietSite, p.seed, 80, v.assumptions);
      if (d && d !== 'unsupported') { before = a; after = b; found = d; again = true; }
    }
  }
  return { ...p, before, after, ...found };
}
