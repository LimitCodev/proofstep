// evidence/interpreter/base.ts - the state of one run.
import { hash } from './hash';
import type { Fields, Item, Reading, World } from './types';

export interface Flow { item: Item; seen: Fields; vars: Map<string, string>; steps: number[] | null }   // `seen`: the copy taken at the start or at the last re-fetch

/** State that every part of a run shares. Each part extends the one before: values, conditions, actions, run. */
export class Base {
  protected past = 1;                              // hash of everything done so far
  protected base = 0; protected block = 0;
  protected store = new Map<Item, Fields>();       // what Jira really holds now
  constructor(protected w: World, protected r: Reading) {}
  protected chance(p: number, ...of: (string | number)[]) { return hash(this.w.seed, ...of) % 1000 < p * 1000; }
  protected now(i: Item): Fields { let f = this.store.get(i); if (!f) this.store.set(i, f = { ...i.fields }); return f; }
  protected flow(item: Item, vars = new Map<string, string>(), steps: number[] | null = null): Flow { return { item, seen: { ...this.now(item) }, vars: new Map(vars), steps }; }
  protected bill(f: Flow, n = 1, blockwise = n) { if (f.steps) f.steps[0] += n; else this.base += n; this.block += blockwise; }
}
