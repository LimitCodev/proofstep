// evidence/interpreter/conditions.ts - what each condition and each search says about an item.
import type { AssumptionId, Json, Node } from '../../shared/contracts';
import type { Flow } from './base';
import { fieldId, matches, MULTI, same, TEXT } from './fields';
import { canon, hash } from './hash';
import { negate, parseJql, type Jql } from './jql';
import { no, StopFlow, type Fields, type Item } from './types';
import { Values } from './values';

export class Conditions extends Values {
  protected broke: AssumptionId[] = [];
  protected test(n: Node, f: Flow): boolean {
    const v = n.value as Record<string, Json>;
    if (n.type === 'jira.jql.condition') return this.search(f, f.item, String(n.value));
    if (n.type === 'jira.comparator.condition') {
      const a = this.render(String(v.first ?? ''), f, n), b = this.render(String(v.second ?? ''), f, n);
      if (v.operator === 'EQUALS') return same(a, b, this.r);
      if (v.operator === 'NOT_EQUALS') return !same(a, b, this.r);
      return this.chance(0.6, 'compare', String(v.operator), a, b);
    }
    if (n.type === 'jira.issue.condition') return this.fieldTest(v, this.r.fields === 'at-once' ? this.now(f.item) : f.seen);
    // Anything else: a yes/no we cannot predict, which may change after every effect.
    return this.w.forced?.[n.type] ?? this.chance(0.7, n.type, canon(n.value), f.item.key, this.past);
  }
  protected fieldTest(v: Record<string, Json>, fields: Fields): boolean {
    const ref = v.selectedField as { value: string }, cmp = String(v.comparison), arg = v.compareValue as { type?: string; value?: Json; source?: Json; modifier?: Json } | null;
    const id = fieldId(this.w, ref.value) ?? no(`field ${ref.value}`), have = fields[id] ?? [];
    if (cmp === 'EMPTY') return have.length === 0;
    if (cmp === 'NOT_EMPTY') return have.length > 0;
    if (!arg || arg.source || arg.modifier || !['ID', 'NAME'].includes(String(arg.type))) return no('comparison value');
    const list = cmp === 'ONE_OF' ? JSON.parse(String(arg.value)) as string[] : [String(arg.value)];
    const hit = have.some((o) => list.some((x) => matches(o, String(arg.type), x, this.r)));
    if (MULTI.includes(id) || !['EQUALS', 'NOT_EQUAL', 'ONE_OF'].includes(cmp)) return this.chance(0.6, 'field', cmp, canon(have), canon(arg));   // not documented
    return cmp === 'NOT_EQUAL' ? !hit && (have.length > 0 || this.r.notEqualTakesEmpty) : hit;
  }
  protected query(f: Flow, template: string): Jql {
    const text = this.render(template, f, null);
    try { return parseJql(text); } catch (e) { if (e instanceof SyntaxError) { if (template === text) no(e.message); throw new StopFlow(); } throw e; }
  }
  /** When the turn of an item comes: does the search still say the same about it? */
  protected still(q: Jql | undefined, f: Flow, selected: boolean, id: AssumptionId): void { if (q && this.holds(q, this.r.jql === 'lags' ? f.item.index : f.seen, f.item) !== selected) this.broke.push(id); }
  protected matches(q: Jql, f: Flow, item: Item): boolean {
    return this.holds(q, this.r.jql === 'lags' ? item.index : this.r.jql === 'after-refetch' && item === f.item ? f.seen : this.now(item), item);
  }
  protected search(f: Flow, item: Item, template: string): boolean { return this.matches(this.query(f, template), f, item); }
  protected holds(q: Jql, fields: Fields, item: Item): boolean {
    switch (q.op) {
      case 'and': return q.of.every((x) => this.holds(x, fields, item));
      case 'or': return q.of.some((x) => this.holds(x, fields, item));
      case 'not': return this.r.notIsComplement || q.of.op === 'opaque' ? !this.holds(q.of, fields, item) : this.holds(negate(q.of), fields, item);
      case 'opaque': return this.w.forced?.[q.text] ?? this.chance(0.7, 'jql', q.text.toLowerCase(), item.key, canon(fields));
    }
    const id = fieldId(this.w, q.field);
    // statusCategory follows the status; any other unknown name depends on the whole item.
    if (id === undefined || TEXT.includes(id)) {
      const on = q.field === 'statuscategory' ? canon(fields.status ?? []) : canon(fields);
      const yes = (x: string) => q.field === 'statuscategory' ? ['new', 'indeterminate', 'done'][hash(this.w.seed, on) % 3] === x.toLowerCase() : this.chance(0.5, q.field, x, on);
      const forced = this.w.forced?.[`${q.field}=${q.values.join()}`];
      if (q.op === 'empty' || q.op === 'not empty') return this.chance(0.3, q.field, 'empty', on) === (q.op === 'empty');
      return (forced ?? q.values.some(yes)) === (q.op === 'in');
    }
    const have = fields[id] ?? [], hit = have.some((o) => q.values.some((x) => matches(o, 'JQL', x, this.r)));
    return q.op === 'empty' ? have.length === 0 : q.op === 'not empty' ? have.length > 0 : q.op === 'in' ? hit : have.length > 0 && !hit;
  }
}
