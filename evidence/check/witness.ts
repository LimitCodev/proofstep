// evidence/check/witness.ts - acts out the engine's counterexample.
import type { Logic, Witness } from '../../shared/contracts';
import { makeWorld, vocabulary } from '../generate/worlds';
import { fieldId } from '../interpreter/fields';
import { hash } from '../interpreter/hash';
import { run } from '../interpreter/run';
import type { Reading, World } from '../interpreter/types';
import { difference, ok, readings, same } from './compare';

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
