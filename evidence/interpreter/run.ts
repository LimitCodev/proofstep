// evidence/interpreter/run.ts - runs ONE rule on ONE concrete world and lists what happens.
// Written from the documented behaviour of Jira Automation, without looking at the Rust engine: it exists to contradict it.
import type { Json, Logic, Node } from '../../shared/contracts';
import { Actions } from './actions';
import type { Flow } from './base';
import { canon } from './hash';
import type { Jql } from './jql';
import { no, StopFlow, Unsupported, type Item, type Outcome, type Reading, type Result, type World } from './types';

export function run(rule: Logic, world: World, reading: Reading): Result {
  try { return new Run(world, reading).go(rule); } catch (e) { if (e instanceof Unsupported) return { unsupported: e.message }; throw e; }
}
class Run extends Actions {
  protected perItem: number[][] = [];
  protected later: (() => void)[] = [];

  go(rule: Logic): Outcome {
    if (rule.trigger.component !== 'TRIGGER') no('no trigger');
    const scheduled = rule.trigger.type === 'jira.jql.scheduled', cfg = (rule.trigger.value ?? {}) as Record<string, Json>;
    let start = [this.w.trigger], among = start, query: Jql | undefined;
    if (scheduled && cfg.executionMode === 'jql') {
      if (cfg.onlyUpdatedIssues || cfg.processIssuesInBulk) no('scheduled trigger option');
      if (JSON.stringify(rule.components).includes('jira.condition.container.block')) no('if/else is evaluated on the whole set after a scheduled search');
      query = this.query(this.flow(this.w.trigger), String(cfg.jql ?? ''));
      among = this.w.items; start = among.filter((i) => this.holds(query!, this.r.jql === 'lags' ? i.index : i.fields, i));
    }
    this.base = this.block = 1;
    for (const item of among) {
      const f = this.flow(item); this.still(query, f, start.includes(item), 'trigger-sees-same-data');
      if (!start.includes(item)) continue;
      if (!this.stops(() => { for (const c of rule.trigger.conditions ?? []) if (!this.test(c, f)) throw new StopFlow(); })) this.stops(() => this.all(rule.components, f, false));
    }
    for (let next = this.later.shift(); next; next = this.later.shift()) next();
    const free = !this.acted;                    // a run that performs no action is not billed
    return { effects: this.effects, log: this.log, broke: this.broke, steps: { base: free ? 0 : this.base, items: free ? [] : this.perItem, blockwise: free ? 0 : this.block } };
  }
  protected stops(f: () => void): boolean { try { f(); return false; } catch (e) { if (e instanceof StopFlow) return true; throw e; } }
  protected all(list: Node[], f: Flow, inPath: boolean): void { for (const n of list) if (!this.step(n, f, inPath)) return; }
  /** False: leave this list of steps. */
  protected step(n: Node, f: Flow, inPath: boolean): boolean {
    if (n.component === 'CONDITION' && n.type === 'jira.condition.container.block') { this.ifElse(n, f); return true; }
    if (n.component === 'CONDITION') {
      this.bill(f);
      if (this.test(n, f)) return true;
      if (inPath && this.r.falseInPath === 'stops-path') return false;
      throw new StopFlow();
    }
    if (n.component === 'ACTION') { this.action(n, f); return true; }
    if (n.component === 'BRANCH' && n.type === 'jira.issue.related') { this.branch(n, f); return true; }
    return no(`component ${n.component} ${n.type}`);
  }
  protected ifElse(n: Node, f: Flow): void {
    this.bill(f);
    for (const p of n.children ?? []) {
      if (p.type !== 'jira.condition.if.block' || (p.value as { conditionMatchType?: string } | null)?.conditionMatchType !== 'ALL') no('if/else path options');
      let ok = true, checked = 0;
      for (const c of p.conditions ?? []) { checked++; if (!(ok = this.test(c, f))) break; }
      this.bill(f, checked, checked ? 1 : 0);
      if (ok) { this.all(p.children ?? [], f, true); return; }
    }
  }
  protected branch(n: Node, f: Flow): void {
    if (f.steps) no('branch inside a branch');
    const v = (n.value ?? {}) as Record<string, Json>;
    if (v.onlyUpdatedIssues || v.processIssuesInBulk) no('branch option');
    this.bill(f);
    const kind = String(v.relatedType);
    let items: Item[], among: Item[] | undefined, query: Jql | undefined;
    if (kind === 'jql') { query = this.query(f, String(v.jql ?? '')); among = [...(this.r.branchHasTrigger ? [this.w.trigger] : []), ...this.w.items]; items = among.filter((i) => this.matches(query!, f, i)); }
    else if (kind === 'current') items = [f.item];
    else if (['parent', 'epic', 'subtasks', 'linked', 'children'].includes(kind)) {
      items = this.w.items.filter((i) => this.chance(0.5, kind, canon(v.linkTypes), i.key)).slice(0, kind === 'parent' || kind === 'epic' ? 1 : 9);
    } else return no(`branch over ${kind}`);
    const vars = new Map(f.vars);
    const bill: number[] = []; this.perItem.push(bill);
    const body = () => {
      for (const i of among ?? items) {
        const steps = [0], own = this.flow(i, vars, steps); this.still(query, own, items.includes(i), 'branch-items-stable');
        if (items.includes(i)) { this.stops(() => this.all(n.children ?? [], own, false)); bill.push(steps[0]); }
      }
    };
    if (this.r.branch === 'inline') body(); else this.later.push(body);
  }
}
