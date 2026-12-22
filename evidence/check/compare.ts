// evidence/check/compare.ts - runs two rules in many worlds, under every reading that can matter.
import type { AssumptionId, Logic } from '../../shared/contracts';
import { Rng } from '../generate/rng';
import { makeWorld, vocabulary } from '../generate/worlds';
import { canon, hash } from '../interpreter/hash';
import { run } from '../interpreter/run';
import type { Outcome, Reading, Result, World } from '../interpreter/types';
import type { Counts } from './report';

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
export const ok = (r: Result): r is Outcome => !('unsupported' in r);
export const done = (x: Outcome) => canon([x.effects, x.log]);
export const same = (a: Outcome, b: Outcome) => done(a) === done(b);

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
