// evidence/check.ts - everything we check about one pair of rules. run.ts and the tests share it.
import { analyzeOne, explain, verify } from '../src/adapt';
import type { AssumptionId, Cost, Logic, Node, Witness } from '../shared/contracts';
import { copy, makePair, makeWorld, Rng, vocabulary } from './generate';
import { canon, fieldId, hash, run, type Outcome, type Reading, type Result, type World } from './interpreter';

export interface Problem { kind: 'FALSE PROVEN' | 'UNSOUND REWRITE' | 'WRONG COST' | 'DEARER REWRITE' | 'NOT SYMMETRIC' | 'NOT DETERMINISTIC' | 'SELF REFUTED'; seed: number; detail: string; before?: Logic; after?: Logic; quietSite?: boolean; world?: World; reading?: Reading }
export type Counts = Record<string, number>;
export interface Report { counts: Counts; problems: Problem[]; unconfirmed: number[] }

const has = (s: string, ...words: string[]) => words.some((w) => s.includes(w));
/** Every combination of the readings that can matter for these rules; the finer doubts vary with the world. */
export function readings(rules: Logic[], quietSite: boolean, seed: number): Reading[] {
  const s = JSON.stringify(rules), r = new Rng(seed ^ 0x5bd1e995), two = ['at-once', 'after-refetch'] as const;
  const rest = { branch: r.pick(['inline', 'after-main'] as const), notEqualTakesEmpty: r.chance(0.5), notIsComplement: r.chance(0.5), ignoreCase: r.chance(0.5), branchHasTrigger: r.chance(0.3), textDecidesKind: r.chance(0.3) };
  const out: Reading[] = [];
  for (const jql of has(s, 'jql', 'JQL') ? [...two, 'lags' as const] : two.slice(1)) for (const fields of has(s, 'jira.issue.condition') ? two : two.slice(1))
    for (const smart of has(s, '{{') ? two : two.slice(1)) for (const falseInPath of has(s, 'if.block') ? ['stops-path', 'stops-rule'] as const : ['stops-path'] as const)
      for (const othersReact of quietSite ? [false] : [false, true]) out.push({ jql, fields, smart, falseInPath, othersReact, ...rest });
  return out;
}
const ok = (r: Result): r is Outcome => !('unsupported' in r);
const done = (x: Outcome) => canon([x.effects, x.log]);
const same = (a: Outcome, b: Outcome) => done(a) === done(b);
const start = (x: Logic) => canon({ ...x.trigger, conditions: null });

/** The first world and reading where the two rules do different things. Runs that break an assumption printed with the proof are set aside. */
export function difference(before: Logic, after: Logic, quietSite: boolean, seed: number, worlds: number, assumed: readonly AssumptionId[], count?: Counts, each?: (w: World, r: Reading, a: Outcome, b: Outcome) => void): { world: World; reading: Reading; a: Outcome; b: Outcome } | 'unsupported' | null {
  const v = vocabulary(before, after);
  let ran = false;
  for (let i = 0; i < worlds; i++) {
    const world = makeWorld(v, hash(seed, i));
    for (const reading of readings([before, after], quietSite, hash(seed, i))) {
      const a = run(before, world, reading), b = run(after, world, reading);
      if (!ok(a) || !ok(b)) continue;
      if ([...a.broke, ...b.broke].some((x) => assumed.includes(x))) { if (count) count['runs set aside, printed assumption broken'] = (count['runs set aside, printed assumption broken'] ?? 0) + 1; continue; }
      ran = true; if (count) { count['runs compared'] = (count['runs compared'] ?? 0) + 1; if (a.effects.length) count['runs compared, with effects'] = (count['runs compared, with effects'] ?? 0) + 1; }
      each?.(world, reading, a, b);
      if (!same(a, b)) return { world, reading, a, b };
    }
  }
  return ran ? null : 'unsupported';
}

// ---------- witnesses ----------
/** Puts the engine's `given` into a random world. Returns how many facts could not be written down as field values. */
function stage(w: World, given: Witness['given']): number | null {
  let loose = 0;
  for (const g of given) {
    let name = g.name; const inBranch = /^branch item:? /.test(name);
    if (inBranch) name = name.replace(/^branch item:? /, '');
    const items = inBranch ? w.items : [w.trigger]; if (!items.length) return null;
    const empty = / is empty$/.exec(name), id = fieldId(w, name.replace(/ is empty$/, '').replace(/^(ID|NAME):/, ''));
    if (id !== undefined && (!empty || ['true', 'false'].includes(g.value))) {
      const all = (w.options[id] ??= []), wantEmpty = empty ? g.value === 'true' : g.value === 'empty';
      const fits = all.filter((o) => empty || (g.value === 'any other value' ? o.id.startsWith('?') && o.name.startsWith('?') : [o.id, o.name, o.key].includes(g.value)));
      if (!wantEmpty && !fits.length) return null;
      for (const i of items) { const now = i.fields[id]; i.fields[id] = i.index[id] = wantEmpty ? [] : empty && now?.length ? now : [fits[hash(w.seed, id) % fits.length]]; }
    } else if (/^JQL: /.test(name) && ['true', 'false'].includes(g.value)) { (w.forced ??= {})[name.slice(5)] = g.value === 'true'; loose++; }
    else if (/ matches$/.test(name)) { (w.forced ??= {})[name.replace(/ matches$/, '')] = g.value === 'true'; loose++; }
    else loose++;
  }
  return loose;
}
function readingOf(model: string, r: Reading): Reading {
  if (model.startsWith('every')) return r;
  const when = (what: string) => (new RegExp(`${what}[^,;]* right away`).test(model) ? 'at-once' : 'after-refetch') as 'at-once' | 'after-refetch';
  return { ...r, jql: when('by JQL'), fields: when('by field conditions'), smart: when('by smart values'), falseInPath: model.includes('stops the whole rule') ? 'stops-rule' : 'stops-path' };
}
/** exact: every fact became a field value. partly: some facts are only names of conditions. other: only a different world shows it. */
export function replay(before: Logic, after: Logic, w: Witness, quietSite: boolean, seed: number): 'exact' | 'partly' | 'other world' | 'not confirmed' | 'unsupported' {
  const v = vocabulary(before, after);
  for (let i = 0; i < 400; i++) {
    const world = makeWorld(v, hash(seed, 'witness', i)), loose = stage(world, w.given); if (loose === null) continue;
    for (const base of readings([before, after], quietSite, hash(seed, i)).filter((_, k) => i < 40 || k === i % 7)) {
      const reading = readingOf(w.model, base), a = run(before, world, reading), b = run(after, world, reading);
      if (!ok(a) || !ok(b)) return 'unsupported';
      if (!same(a, b)) return loose ? 'partly' : 'exact';
    }
  }
  const d = difference(before, after, quietSite, hash(seed, 'other'), 150, []);
  return d === 'unsupported' ? d : d ? 'other world' : 'not confirmed';
}

// ---------- costs ----------
const total = (x: Outcome) => x.steps.base + x.steps.items.flat().reduce((p, q) => p + q, 0);
/** `perItem` describes one path, so the lower bound holds only when the items of a branch all take the same one. */
const alike = (x: Outcome) => x.steps.items.every((l) => new Set(l).size < 2);
const within = (c: Cost, x: Outcome): boolean => {
  const n = x.steps.items.map((l) => l.length);     // with two branches, `perItem` adds one item of each
  if (total(x) === 0) return c.free;
  return (!alike(x) || total(x) >= c.cheapest.base + c.cheapest.perItem * (n.length ? Math.min(...n) : 0)) && total(x) <= c.dearest.base + c.dearest.perItem * Math.max(0, ...n);
};

// ---------- a smaller repro ----------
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

// ---------- one pair ----------
/** Cases per call. The product allows ten times more; some generated rules would then take 20 s each. */
const BUDGET = 300_000;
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
    const c = costs[i]; if (!c) return; add('billed runs checked'); if (!alike(x)) add('billed runs checked, upper bound only');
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
