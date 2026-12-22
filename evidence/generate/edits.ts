// evidence/generate/edits.ts - tempting edits of a rule: some keep its behaviour, most do not.
import type { Json, Logic, Node } from '../../shared/contracts';
import { copy, Rng } from './rng';
import { RuleMaker } from './rules';

type Edit = (g: RuleMaker, x: Logic) => boolean;                       // changes `x` in place; false when it does not apply
const lists = (x: Logic): Node[][] => { const out = [x.components]; const walk = (n: Node) => { if (n.component === 'BRANCH' || n.component === 'CONDITION_BLOCK') out.push(n.children!); n.children?.forEach(walk); }; x.components.forEach(walk); return out; };
const spots = (x: Logic, ok: (n: Node, next?: Node) => boolean) => lists(x).flatMap((l) => l.flatMap((n, i) => (ok(n, l[i + 1]) ? [{ l, i }] : [])));
const everyNode = (x: Logic): Node[] => { const out: Node[] = []; const walk = (n: Node) => { out.push(n); n.conditions?.forEach(walk); n.children?.forEach(walk); }; [...(x.trigger.conditions ?? []), ...x.components].forEach(walk); return out; };
const loose = (n?: Node) => n?.component === 'CONDITION' && n.type !== 'jira.condition.container.block';
const isJql = (n?: Node) => n?.type === 'jira.jql.condition';
const at = (g: RuleMaker, s: { l: Node[]; i: number }[], f: (l: Node[], i: number) => void) => { if (!s.length) return false; const { l, i } = g.r.pick(s); f(l, i); return true; };
const swap = (l: Node[], i: number) => { [l[i], l[i + 1]] = [l[i + 1], l[i]]; };

export const EDITS: Record<string, Edit> = {
  'drop step': (g, x) => at(g, spots(x, () => true), (l, i) => l.splice(i, 1)),
  'drop condition': (g, x) => at(g, spots(x, loose), (l, i) => l.splice(i, 1)),
  'drop repeated condition': (g, x) => { const seen = new Set<string>(); return at(g, spots(x, loose).filter(({ l, i }) => { const k = JSON.stringify([l[i].type, l[i].value]); return seen.has(k) || !seen.add(k); }), (l, i) => l.splice(i, 1)); },
  'repeat condition later': (g, x) => at(g, spots(x, loose), (l, i) => l.splice(i + 1 + g.r.int(l.length - i), 0, { ...copy(l[i]), id: '900' })),
  'swap steps': (g, x) => at(g, spots(x, (_, next) => !!next), swap),
  'swap conditions': (g, x) => at(g, spots(x, (n, next) => loose(n) && loose(next)), swap),
  'move across re-fetch': (g, x) => at(g, spots(x, (n, next) => !!next && [n.type, next.type].includes('jira.issue.refresh.issue')), swap),
  'drop re-fetch': (g, x) => at(g, spots(x, (n) => n.type === 'jira.issue.refresh.issue'), (l, i) => l.splice(i, 1)),
  negate: (g, x) => { const all = everyNode(x).filter((n) => isJql(n) || n.type === 'jira.issue.condition' || n.type === 'jira.comparator.condition'); if (!all.length) return false; const n = g.r.pick(all), v = n.value as Record<string, Json>;
    if (isJql(n)) n.value = String(n.value).includes(' = ') && g.r.chance(0.7) ? String(n.value).replace(' = ', ' != ') : `NOT (${n.value})`;
    else if (n.type === 'jira.comparator.condition') v.operator = v.operator === 'EQUALS' ? 'NOT_EQUALS' : 'EQUALS';
    else v.comparison = ({ EQUALS: 'NOT_EQUAL', NOT_EQUAL: 'EQUALS', EMPTY: 'NOT_EMPTY', NOT_EMPTY: 'EMPTY' } as Record<string, string>)[String(v.comparison)] ?? 'EQUALS'; return true; },
  'lift into trigger': (g, x) => at(g, spots(x, loose).filter(({ l }) => l === x.components), (l, i) => { (x.trigger.conditions ??= []).push(l.splice(i, 1)[0]); }),
  'lift first condition': (_, x) => { if (!loose(x.components[0])) return false; (x.trigger.conditions ??= []).push(x.components.shift()!); return true; },
  'merge edits': (g, x) => at(g, spots(x, (n, next) => n.type === 'jira.issue.edit' && next?.type === n.type), (l, i) => { const [a, b] = [l[i].value, l[i + 1].value] as { operations: Json[] }[]; a.operations.push(...b.operations); l.splice(i + 1, 1); }),
  'merge edits across a step': (g, x) => at(g, spots(x, (n) => n.type === 'jira.issue.edit').filter(({ l, i }) => l[i + 2]?.type === 'jira.issue.edit'), (l, i) => { const [a, b] = [l[i].value, l[i + 2].value] as { operations: Json[] }[]; a.operations.push(...b.operations); l.splice(i + 2, 1); }),
  'split edit': (g, x) => at(g, spots(x, (n) => n.type === 'jira.issue.edit' && (n.value as { operations: Json[] }).operations.length > 1), (l, i) => { const b = copy(l[i]); (l[i].value as { operations: Json[] }).operations.pop(); (b.value as { operations: Json[] }).operations.splice(0, 1); b.id = '901'; l.splice(i + 1, 0, b); }),
  'merge JQL': (g, x) => at(g, spots(x, (n, next) => isJql(n) && isJql(next)), (l, i) => { l[i].value = `(${l[i].value}) AND (${l[i + 1].value})`; l.splice(i + 1, 1); }),
  'merge JQL without parentheses': (g, x) => at(g, spots(x, (n, next) => isJql(n) && isJql(next)), (l, i) => { l[i].value = `${l[i].value} AND ${l[i + 1].value}`; l.splice(i + 1, 1); }),
  'push into branch JQL': (g, x) => at(g, spots(x, (n) => n.component === 'BRANCH' && isJql(n.children?.[0]) && (n.value as { relatedType: string }).relatedType === 'jql'), (l, i) => { const v = l[i].value as { jql: string }; v.jql = `(${v.jql}) AND (${l[i].children!.shift()!.value})`; }),
  'push into scheduled JQL': (_, x) => { const v = x.trigger.value as { jql: string }; if (x.trigger.type !== 'jira.jql.scheduled' || !isJql(x.components[0])) return false; v.jql = `(${v.jql}) AND (${x.components.shift()!.value})`; return true; },
  'change constant': (g, x) => { const s = JSON.stringify(x), found = ['High', 'Low', 'Done', 'In Review', 'Bug', 'Task', 'Platform', 'Support', '10200', '10001', 'ping'].filter((w) => s.includes(w)); if (!found.length) return false;
    const w = g.r.pick(found), hits = [...s.matchAll(new RegExp(w, 'g'))], h = g.r.pick(hits), to = g.r.pick(['Low', 'High', 'Done', 'Bug', w.toLowerCase(), '10201'].filter((y) => y !== w)); Object.assign(x, JSON.parse(s.slice(0, h.index) + to + s.slice(h.index + w.length))); return true; },
  'step into the path above': (g, x) => at(g, spots(x, (n, next) => !!next && n.type === 'jira.condition.container.block'), (l, i) => { l[i].children!.at(-1)!.children!.push(...l.splice(i + 1, 1)); }),
  'step out of its path': (g, x) => at(g, spots(x, (n) => n.type === 'jira.condition.container.block' && !!n.children?.at(-1)?.children?.length), (l, i) => { l.splice(i + 1, 0, l[i].children!.at(-1)!.children!.pop()!); }),
  'if to loose condition': (g, x) => at(g, spots(x, (n) => n.type === 'jira.condition.container.block' && n.children?.length === 1), (l, i) => { const p = l[i].children![0]; l.splice(i, 1, ...p.conditions!, ...p.children!); }),
  'loose condition to if': (g, x) => at(g, spots(x, (n, next) => loose(n) && !!next && next.component !== 'BRANCH'), (l, i) => { const [c, ...rest] = l.splice(i); l.push(g.node('CONDITION', 'jira.condition.container.block', {}, { children: [g.node('CONDITION_BLOCK', 'jira.condition.if.block', { conditionMatchType: 'ALL' }, { conditions: [c], children: rest })] })); }),
  'swap paths': (g, x) => { const all = everyNode(x).filter((n) => n.type === 'jira.condition.container.block' && n.children!.length > 1); if (!all.length) return false; swap(g.r.pick(all).children!, 0); return true; },
  'drop path': (g, x) => { const all = everyNode(x).filter((n) => n.type === 'jira.condition.container.block' && n.children!.length > 1); if (!all.length) return false; const c = g.r.pick(all).children!; c.splice(g.r.int(c.length), 1); return true; },
  'other spelling': (g, x) => { const all = everyNode(x).filter((n) => /"type":"(ID|NAME)"/.test(JSON.stringify(n.value))); if (!all.length) return false; const n = g.r.pick(all), s = JSON.stringify(n.value); n.value = JSON.parse(s.replace(/"type":"(ID|NAME)"/, (_, t) => `"type":"${t === 'ID' ? 'NAME' : 'ID'}"`)); return true; },
};
/** A rule and one or two tempting edits of it. */
export function makePair(seed: number): { before: Logic; after: Logic; edits: string[] } {
  for (let k = 0; ; k++) {
    const g = new RuleMaker(new Rng(seed + k * 0x9e3779b1)), before = g.rule(), after = copy(before), edits: string[] = [];
    const names = Object.keys(EDITS);
    for (let tries = 0, want = g.r.chance(0.25) ? 2 : 1; tries < 40 && edits.length < want; tries++) { const e = g.r.pick(names); if (EDITS[e](g, after)) edits.push(e); }
    if (edits.length && JSON.stringify(before) !== JSON.stringify(after)) return { before, after, edits };
  }
}
