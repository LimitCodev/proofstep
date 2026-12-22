// evidence/interpreter.ts - runs ONE rule on ONE concrete world and lists what happens.
// Written from the documented behaviour of Jira Automation, without looking at the Rust engine: it exists to contradict it.
import type { AssumptionId, Json, Logic, Node } from '../shared/contracts';

/** How Jira behaves where its documentation is silent. A proof must hold for every combination. */
export interface Reading {
  jql: 'at-once' | 'after-refetch' | 'lags';     // when a JQL condition sees edits; "lags": the search index stays old for the whole run
  fields: 'at-once' | 'after-refetch';           // the same for "work item fields" conditions
  smart: 'at-once' | 'after-refetch';            // the same for {{issue.*}}
  falseInPath: 'stops-path' | 'stops-rule';
  othersReact: boolean;                          // another rule may change the item after each effect
  branch: 'inline' | 'after-main';
  notEqualTakesEmpty: boolean;                   // field condition "does not equal" on an empty field
  notIsComplement: boolean;                      // JQL NOT (...): plain negation, or != pushed inside (which drops empties)
  ignoreCase: boolean;
  textDecidesKind: boolean;                      // {"type":"ID","value":"Epic"} occurs in exports: by its text it is a name
  branchHasTrigger: boolean;                     // a JQL branch may also return the item that started the rule
}
/** One selectable value. A rule may name it by id, by name or (projects) by key. */
export interface Option { id: string; name: string; key?: string }
export type Fields = Record<string, Option[]>;   // [] is an empty field
export interface Item { key: string; fields: Fields; index: Fields }   // `index`: what a stale search would still see
export interface World {
  seed: number;
  trigger: Item; items: Item[];
  options: Record<string, Option[]>;             // every value a field can take in this site
  customNames: Record<string, string>;           // "team" -> customfield_10080: two spellings may be one field
  forced?: Record<string, boolean>;              // truth of conditions this interpreter cannot read, by jqlText()
}
export interface Effect { item: string; what: string; detail: string }
/** `log`: each line starts with the number of effects before it. `items`: one list per branch.
 *  `broke`: assumptions that failed in this run: an earlier item changed whether a later one matches the JQL that selects them. */
export interface Outcome { effects: Effect[]; log: string[]; broke: AssumptionId[]; steps: { base: number; items: number[][]; blockwise: number } }
export type Result = Outcome | { unsupported: string };

export class Unsupported extends Error {}
class StopFlow extends Error {}                  // a false condition: ends the rule, or the current branch item
const no = (why: string): never => { throw new Unsupported(why); };

export function hash(...parts: (string | number)[]): number {
  let h = 0x811c9dc5;
  for (const p of parts) { const s = `${p}\u0001`; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); }
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39);
  return (h ^ (h >>> 15)) >>> 0;
}
export const canon = (v: unknown): string => Array.isArray(v) ? `[${v.map(canon).join()}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${k}:${canon((v as Record<string, unknown>)[k])}`).join()}}` : JSON.stringify(v ?? null);

// ---------- fields ----------
const SYSTEM: Record<string, string> = { type: 'issuetype', 'issue type': 'issuetype', 'work type': 'issuetype', 'due date': 'duedate', due: 'duedate', 'fix versions': 'fixversions', fixversion: 'fixversions', component: 'components' };
export const KNOWN = ['project', 'issuetype', 'status', 'priority', 'resolution', 'assignee', 'reporter', 'summary', 'description', 'duedate', 'labels', 'components', 'fixversions'];
const TEXT = ['summary', 'description', 'duedate'];
/** Every work item has these. */
export const NEVER_EMPTY = ['project', 'issuetype', 'status'];
const MULTI = ['labels', 'components', 'fixversions'];
/** Field id for a reference by id or by name; undefined when this site has no such field. */
export function fieldId(w: World, ref: string): string | undefined {
  const r = ref.toLowerCase();
  const cf = /^cf\[(\d+)\]$/.exec(r); if (cf) return `customfield_${cf[1]}`;
  if (/^customfield_\d+$/.test(r)) return r;
  const s = SYSTEM[r] ?? r;
  return KNOWN.includes(s) ? s : w.customNames[r];
}
const same = (a: string, b: string, r: Reading) => a === b || (r.ignoreCase && a.toLowerCase() === b.toLowerCase());
const matches = (o: Option, how: string, text: string, r: Reading) =>
  how !== 'JQL' && r.textDecidesKind ? (/^\d+$/.test(text) ? o.id === text : same(o.name, text, r)) : how === 'ID' ? o.id === text : how === 'NAME' ? same(o.name, text, r) : o.id === text || same(o.name, text, r) || (o.key !== undefined && same(o.key, text, r));

// ---------- JQL ----------
type Jql = { op: 'and' | 'or'; of: Jql[] } | { op: 'not'; of: Jql } | { op: 'in' | 'not in' | 'empty' | 'not empty'; field: string; values: string[] } | { op: 'opaque'; text: string };
const tokens = (s: string) => s.match(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[(),]|!=|!~|<=|>=|[=<>~]|[^\s(),=<>~!"']+/g) ?? [];
const bare = (t: string) => /^["']/.test(t) ? t.slice(1, -1).replace(/\\(.)/g, '$1') : t;
export const jqlText = (s: string) => tokens(s).join(' ');
export function parseJql(src: string): Jql {
  const t = tokens(src.replace(/\border\s+by\b.*$/is, '')); let i = 0;
  const word = (k = 0) => (t[i + k] ?? '').toLowerCase();
  const fail = (): never => { throw new SyntaxError(`JQL: ${src}`); };
  const or = (): Jql => { const of = [and()]; while (word() === 'or' || word() === '||') { i++; of.push(and()); } return of.length > 1 ? { op: 'or', of } : of[0]; };
  const and = (): Jql => { const of = [unary()]; while (word() === 'and' || word() === '&&') { i++; of.push(unary()); } return of.length > 1 ? { op: 'and', of } : of[0]; };
  const unary = (): Jql => {
    if (word() === 'not') { i++; return { op: 'not', of: unary() }; }
    if (word() === '(') { i++; const x = or(); if (word() !== ')') fail(); i++; return x; }
    return clause();
  };
  const value = (): string | null => {           // null: a function call or something else we do not read
    const v = t[i++] ?? fail(); if (/^[(),=<>~]$|^!/.test(v)) fail();
    if (word() !== '(' || /^["']/.test(v)) return bare(v);
    for (let depth = 0; i < t.length;) { const c = t[i++]; if (c === '(') depth++; if (c === ')' && --depth === 0) return null; }
    return fail();
  };
  const clause = (): Jql => {
    const from = i, field = bare(t[i++] ?? fail()).toLowerCase(), opaque = (): Jql => ({ op: 'opaque', text: t.slice(from, i).join(' ') });
    if (/^[(),=<>~]$/.test(field)) fail();
    const op = word(); i++;
    if (op === 'is') { const neg = word() === 'not'; if (neg) i++; if (!['empty', 'null'].includes(word())) fail(); i++; return { op: neg ? 'not empty' : 'empty', field, values: [] }; }
    if (op === '=' || op === '!=') {
      const quoted = /^["']/.test(t[i] ?? ''), v = value(); if (v === null) return opaque();
      if ((!quoted && ['empty', 'null'].includes(v.toLowerCase())) || (field === 'resolution' && v.toLowerCase() === 'unresolved')) return { op: op === '=' ? 'empty' : 'not empty', field, values: [] };
      return { op: op === '=' ? 'in' : 'not in', field, values: [v] };
    }
    if (op === 'in' || (op === 'not' && word() === 'in')) {
      if (op === 'not') i++;
      if (word() !== '(') { value(); return opaque(); }
      i++; const values: (string | null)[] = [value()]; while (word() === ',') { i++; values.push(value()); }
      if (word() !== ')') fail(); i++;
      return values.includes(null) ? opaque() : { op: op === 'in' ? 'in' : 'not in', field, values: values as string[] };
    }
    if (['~', '!~', '<', '>', '<=', '>='].includes(op)) { value(); return opaque(); }
    return no(`JQL operator ${op}`);
  };
  const out = or(); if (i < t.length) fail(); return out;
}

// ---------- one run ----------
interface Flow { item: Item; seen: Fields; vars: Map<string, string>; steps: number[] | null }   // `seen`: the copy taken at the start or at the last re-fetch
const FREE = ['codebarrel.action.log', 'jira.create.variable', 'jira.lookup.issues', 'jira.issue.refresh.issue', 'jira.create.lookup.table'];
const SENDS = ['jira.issue.comment', 'jira.issue.outgoing.webhook', 'jira.issue.outgoing.email', 'slack.notification', 'msteams.notification', 'jira.issue.create'];

export function run(rule: Logic, world: World, reading: Reading): Result {
  try { return new Run(world, reading).go(rule); } catch (e) { if (e instanceof Unsupported) return { unsupported: e.message }; throw e; }
}

class Run {
  private effects: Effect[] = []; private log: string[] = [];
  private past = 1; private beforeLast = 1;      // hash of everything done so far, with and without the last effect
  private base = 0; private perItem: number[][] = []; private block = 0; private acted = false; private broke: AssumptionId[] = [];
  private later: (() => void)[] = [];
  private store = new Map<Item, Fields>();       // what Jira really holds now
  constructor(private w: World, private r: Reading) {}
  private chance(p: number, ...of: (string | number)[]) { return hash(this.w.seed, ...of) % 1000 < p * 1000; }
  private now(i: Item): Fields { let f = this.store.get(i); if (!f) this.store.set(i, f = { ...i.fields }); return f; }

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
  private flow(item: Item, vars = new Map<string, string>(), steps: number[] | null = null): Flow { return { item, seen: { ...this.now(item) }, vars: new Map(vars), steps }; }
  private stops(f: () => void): boolean { try { f(); return false; } catch (e) { if (e instanceof StopFlow) return true; throw e; } }
  private bill(f: Flow, n = 1, blockwise = n) { if (f.steps) f.steps[0] += n; else this.base += n; this.block += blockwise; }

  private all(list: Node[], f: Flow, inPath: boolean): void { for (const n of list) if (!this.step(n, f, inPath)) return; }
  /** False: leave this list of steps. */
  private step(n: Node, f: Flow, inPath: boolean): boolean {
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
  private ifElse(n: Node, f: Flow): void {
    this.bill(f);
    for (const p of n.children ?? []) {
      if (p.type !== 'jira.condition.if.block' || (p.value as { conditionMatchType?: string } | null)?.conditionMatchType !== 'ALL') no('if/else path options');
      let ok = true, checked = 0;
      for (const c of p.conditions ?? []) { checked++; if (!(ok = this.test(c, f))) break; }
      this.bill(f, checked, checked ? 1 : 0);
      if (ok) { this.all(p.children ?? [], f, true); return; }
    }
  }
  private branch(n: Node, f: Flow): void {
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

  // ---------- conditions ----------
  private test(n: Node, f: Flow): boolean {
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
  private fieldTest(v: Record<string, Json>, fields: Fields): boolean {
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
  private query(f: Flow, template: string): Jql {
    const text = this.render(template, f, null);
    try { return parseJql(text); } catch (e) { if (e instanceof SyntaxError) { if (template === text) no(e.message); throw new StopFlow(); } throw e; }
  }
  /** When the turn of an item comes: does the search still say the same about it? */
  private still(q: Jql | undefined, f: Flow, selected: boolean, id: AssumptionId): void { if (q && this.holds(q, this.r.jql === 'lags' ? f.item.index : f.seen, f.item) !== selected) this.broke.push(id); }
  private matches(q: Jql, f: Flow, item: Item): boolean {
    return this.holds(q, this.r.jql === 'lags' ? item.index : this.r.jql === 'after-refetch' && item === f.item ? f.seen : this.now(item), item);
  }
  private search(f: Flow, item: Item, template: string): boolean { return this.matches(this.query(f, template), f, item); }
  private holds(q: Jql, fields: Fields, item: Item): boolean {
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

  // ---------- smart values ----------
  private render(text: string, f: Flow, n: Node | null): string {
    if (!text.includes('{{')) return text;
    return text.replace(/\{\{(.*?)\}\}/gs, (_, inner: string) => {
      const [path, fallback] = inner.split('|', 2), out = this.smart(path.trim(), f, n);
      return out === '' && fallback !== undefined ? fallback.replace(/^"|"$/g, '') : out;
    });
  }
  private smart(path: string, f: Flow, n: Node | null): string {
    const simple = /^[\w -]+(\.[\w -]+)*$/.test(path), [root, ...rest] = path.split('.');
    if (root === 'now') return n?.id ? `now@${n.id}` : no('{{now}} without a component id');
    if (f.vars.has(root)) return simple && !rest.length ? f.vars.get(root)! : `<${hash(path, f.vars.get(root)!)}>`;
    if (root === 'issue' || root === 'triggerIssue') {
      const item = root === 'issue' ? f.item : this.w.trigger, fresh = rest[0] === 'latest';
      if (fresh) rest.shift();
      const fields = fresh || this.r.smart === 'at-once' ? this.now(item) : item === f.item ? f.seen : item.fields;
      if (!simple) return `<${hash(path, item.key, canon(fields))}>`;
      const name = rest.shift() ?? ''; if (name === 'key') return item.key; if (name === 'url') return `/browse/${item.key}`;
      const id = fieldId(this.w, name); if (id === undefined) return `<${hash(name, canon(rest), item.key, canon(fields))}>`;
      return (fields[id] ?? []).map((o) => !rest.length || ['name', 'value', 'displayName'].includes(rest[0]) ? o.name : rest[0] === 'id' ? o.id : `<${hash(o.id, rest.join())}>`).join(', ');
    }
    if (simple && ['initiator', 'rule', 'actor', 'fieldChange', 'changelog', 'comment', 'webhookData', 'pullRequest'].includes(root)) return `<${path}>`;   // fixed by the event
    if (simple && !rest.length && /^\w+$/.test(root)) return '';                               // a missing smart value is empty, not an error
    return `<${hash(path, this.past, canon(this.now(f.item)))}>`;                                // unknown: may depend on anything done so far
  }
  private deep(v: Json | undefined, f: Flow, n: Node): Json {
    if (typeof v === 'string') return this.render(v, f, n);
    if (Array.isArray(v)) return v.map((x) => this.deep(x, f, n));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, this.deep(x, f, n)]));
    return v ?? null;
  }

  // ---------- actions ----------
  private action(n: Node, f: Flow): void {
    const v = n.value as Record<string, Json>, free = FREE.includes(n.type) || n.type.startsWith('rovo.');
    if (n.type === 'jira.issue.refresh.issue') { f.seen = { ...this.now(f.item) }; return; }
    if (n.type === 'codebarrel.action.log') { this.log.push(`${this.effects.length} ${f.item.key} ${canon(this.deep(n.value, f, n))}`); return; }
    if (n.type === 'jira.create.variable') {
      const name = (v?.name as { value?: string } | null)?.value, query = (v?.query as { value?: string } | null)?.value;
      if (!name || query === undefined || v.lazy) no('variable options');
      f.vars.set(name!, this.render(query!, f, n)); return;
    }
    if (n.type === 'jira.lookup.issues') {
      const query = (v?.query as { value?: string } | null)?.value ?? no('lookup options');
      f.vars.set('lookupIssues', this.w.items.concat(this.w.trigger).filter((i) => this.search(f, i, query)).map((i) => `${i.key}${canon(this.r.jql === 'lags' ? i.index : this.now(i))}`).join(', ')); return;
    }
    if (FREE.includes(n.type)) no(`action ${n.type}`);
    if (!free) this.bill(f);
    this.acted = true;
    const store = this.now(f.item), extra = n.connectionId ? ` via ${canon(n.connectionId)}` : '';
    if (n.type === 'jira.issue.edit' || n.type === 'jira.issue.transition') {
      const set: Fields = {};
      if (n.type === 'jira.issue.transition') {
        const d = v.destinationStatus as { type: string; value: string }; if (!d) no('transition without a destination');
        set.status = [this.option('status', d.type, d.value)];
        if (this.chance(0.4, 'post function', set.status[0].id)) set.resolution = this.pick('resolution', 'post');   // workflows often do this
      }
      for (const o of (v.operations ?? []) as { field: { value: string }; type: string; value: Json }[]) {
        if (o.type !== 'SET') no(`edit operation ${o.type}`);
        set[fieldId(this.w, o.field.value) ?? no(`field ${o.field.value}`)] = this.values(o.field.value, o.value, f, n);
      }
      const silent = n.type === 'jira.issue.edit' && v.sendNotifications === false && !v.advancedFields;
      for (const id of NEVER_EMPTY) if (set[id]?.length === 0) delete set[id];      // Jira refuses to empty these
      Object.assign(store, set);
      this.effect(f, `${n.type}${extra}`, canon({ set, advanced: this.deep(v.advancedFields, f, n), notify: v.sendNotifications ?? null, match: this.deep(v.transitionMatch, f, n) }), silent ? set : null);
      if (v.advancedFields) this.scramble(f.item, 1);
      return;
    }
    // Requests, emails and apps may read the item on their own, so what they would see is part of the effect.
    const reads = n.type === 'jira.issue.comment' ? '' : canon([f.seen, store]);
    this.effect(f, `${n.type}${extra}`, `${canon(this.deep(n.value, f, n))} ${reads}`, null);
    if (n.type === 'jira.issue.create') f.vars.set('createdIssue', `NEW-${this.past}`);
    if (n.type === 'jira.issue.outgoing.webhook') f.vars.set('webhookResponse', `R-${this.past}`);
    if (!SENDS.includes(n.type) && !n.type.startsWith('rovo.')) this.scramble(f.item, 1);          // an unknown app can change anything
  }
  private silentSet: Fields | null = null;
  private effect(f: Flow, what: string, detail: string, silent: Fields | null): void {
    // With nobody listening, two silent edits in a row leave the same item as one: compare the net change.
    const last = this.effects.at(-1);
    if (silent && !this.r.othersReact && this.silentSet && last?.item === f.item.key && last.what === what) {
      this.silentSet = { ...this.silentSet, ...silent }; this.effects.pop(); this.past = this.beforeLast;
    } else this.silentSet = silent && { ...silent };
    const e: Effect = { item: f.item.key, what, detail: this.silentSet ? canon(this.silentSet) : detail };
    this.effects.push(e); this.beforeLast = this.past; this.past = hash(this.past, e.item, e.what, e.detail);
    if (this.r.othersReact) this.scramble(f.item, 0.5);
  }
  /** Someone else changes the item. It depends only on what happened so far, so two equal runs get the same surprise. */
  private scramble(item: Item, p: number): void {
    if (!this.chance(p, 'react', this.past)) return;
    const ids = Object.keys(item.fields), id = ids[hash(this.w.seed, 'which', this.past) % ids.length];
    this.now(item)[id] = this.pick(id, this.past);
  }
  private pick(id: string, salt: string | number): Option[] { const all = this.w.options[id] ?? [], k = hash(this.w.seed, 'pick', id, salt) % (all.length + (NEVER_EMPTY.includes(id) ? 0 : 1)); return k < all.length ? [all[k]] : []; }
  private option(id: string, how: string, text: string): Option {
    return this.w.options[id]?.find((o) => matches(o, how, text, { ...this.r, ignoreCase: false })) ?? (TEXT.includes(id) ? { id: text, name: text } : { id: how === 'ID' ? text : `new:${text}`, name: text });
  }
  private values(ref: string, v: Json, f: Flow, n: Node): Option[] {
    const id = fieldId(this.w, ref)!;
    if (v === null || v === '') return [];
    if (Array.isArray(v)) return v.flatMap((x) => this.values(ref, x, f, n));
    if (typeof v === 'string') { const s = this.render(v, f, n); return s === '' ? [] : [this.option(id, 'NAME', s)]; }
    const o = v as { type?: string; value?: string };
    if (typeof v !== 'object' || !['ID', 'NAME'].includes(String(o.type))) return no('edit value');
    const s = this.render(String(o.value), f, n);
    return s === '' ? [] : [this.option(id, o.type!, s)];
  }
}
/** Atlassian documents NOT field = value as field != value, which does not return empty fields. */
function negate(q: Jql): Jql {
  switch (q.op) {
    case 'and': return { op: 'or', of: q.of.map(negate) };
    case 'or': return { op: 'and', of: q.of.map(negate) };
    case 'not': return q.of;
    case 'in': return { ...q, op: 'not in' };
    case 'not in': return { ...q, op: 'in' };
    case 'empty': return { ...q, op: 'not empty' };
    case 'not empty': return { ...q, op: 'empty' };
    case 'opaque': return { op: 'not', of: q };
  }
}
