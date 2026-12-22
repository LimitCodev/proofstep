// Rule JSON and engine answers, in the words a Jira admin uses. A raw mark of a hidden secret is never shown.
import type { Cost, Logic, Node, PathCost, Proof, Witness } from '../../../shared/contracts';
import { reason } from './copy/proof';
import { words as W } from './copy/words';

type Obj = Record<string, any>;
const MARKS = /~hidden:\d+~/;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const cut = (s: string, max = 90) => { const t = s.replace(/\\n|\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };
/** Smart values after the mark stay: they are not secret, and they may be the difference. */
const hide = (s: string) => s.replace(/~hidden:\d+~/g, W.hidden);

export const field = (id: string): string => W.field[id] ?? (/^customfield_\d+$/.test(id) ? W.customField(id.slice(12)) : id);
/** "com.example.marketplace.page-oncall" is shown as "Page oncall". */
export const component = (type: string): string => cap((type.split(/[.:]/).filter(Boolean).pop() ?? type).replace(/[-_]+/g, ' '));

const val = (v: any): string => {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map(val).join(W.or);
  if (typeof v === 'object') return v.type === 'COPY' ? W.fromTrigger : val(v.value);
  try { return typeof v === 'string' && v.startsWith('[') ? val(JSON.parse(v)) : String(v); } catch { return String(v); }
};
const obj = (v: unknown): Obj => (v && typeof v === 'object' ? v : {});

function condition(n: Node): string {
  const v = n.value, o = obj(v), op = (x: unknown) => W.op[String(x)] ?? component(String(x ?? '')).toLowerCase();
  switch (n.type) {
    case 'jira.jql.condition': return typeof v === 'string' ? W.jql(v) : W.anyJql;
    case 'jira.issue.condition': return `${field(val(o.selectedField))} ${op(o.comparison)} ${val(o.compareValue)}`.trim();
    case 'jira.comparator.condition': return `${val(o.first)} ${op(o.operator)} ${val(o.second)}`.trim();
    case 'jira.issues.related.condition': return o.operator === 'allmatch' && o.compareJql
      ? W.relatedAll(o.relatedType === 'subtasks' ? W.subtasks : W.relatedItems, String(o.compareJql)) : W.related;
    case 'cmdb.condition.query': return W.objects(field(val(o.cmdbField)), cut(val(o.cmdbQuery)));
    default: return W.condition[n.type] ?? component(n.type);
  }
}

function action(type: string, v: unknown): string {
  const o = obj(v);
  switch (type) {
    case 'jira.issue.edit': {
      const list = (Array.isArray(o.operations) ? o.operations : []).map((p: Obj) => {
        const f = field(val(p.field)), to = val(p.value);
        return p.type !== 'SET' ? W.edit(f) : to ? W.set(f, cut(to)) : W.clear(f);
      });
      return [...list, ...(o.advancedFields ? [W.editMore] : [])].join(', ') || W.editMore;
    }
    case 'jira.issue.transition': return W.moveTo(val(o.destinationStatus) || W.otherStatus);
    case 'jira.issue.comment': return W.comment(cut(val(o.comment)));
    case 'codebarrel.action.log': return W.log(cut(val(v)));
    case 'jira.issue.refresh.issue': return W.refetch;
    case 'jira.issue.assign': return W.assign;
    case 'jira.issue.create': return W.create;
    case 'jira.issue.outgoing.email': return o.subject ? W.emailAbout(cut(String(o.subject))) : W.email;
    case 'jira.issue.outgoing.webhook': return W.request;
    case 'slack.notification': return W.slack(val(o.channel));
    case 'jira.create.variable': return W.variable(val(o.name));
    case 'jira.lookup.issues': return W.lookup(cut(val(o.query) || val(o.jql)));
    default: return W.action[type] ?? W.run(component(type));
  }
}

function trigger(n: Node): string {
  const o = obj(n.value);
  if (n.type === 'jira.issue.field.changed' && o.fields?.length) return W.changes(val(o.fields.map((f: Obj) => field(val(f)))));
  if (n.type === 'jira.issue.event.trigger:transitioned' && o.toStatus?.length) return W.toStatus(val(o.toStatus));
  if (n.type === 'jira.jql.scheduled') return o.jql ? W.scheduleFor(String(o.jql)) : W.schedule;
  return W.trigger[n.type] ?? W.runs(component(n.type));
}

export interface Step { depth: number; lead: string; text: string; key: string }
/** The rule as a flat list, in the order it runs. Give it masked logic, so that no secret reaches the screen. */
export function steps(l: Logic): Step[] {
  const out: Step[] = [];
  const add = (n: Node, depth: number, lead: string, text: string) => out.push({ depth, lead, text: hide(text), key: JSON.stringify([n.type, n.value ?? null]) });
  const inside = (list: Node[] | null | undefined, depth: number) => { for (const n of list ?? []) walk(n, depth); };
  const walk = (n: Node, depth: number) => {
    if (n.type === 'jira.condition.container.block') { add(n, depth, W.path, ''); inside(n.children, depth + 1); return; }
    if (n.type === 'jira.condition.if.block') {
      if (n.conditions?.length) n.conditions.forEach((c, i) => add(c, depth, i ? (obj(n.value).conditionMatchType === 'ANY' ? W.orIf : W.andIf) : W.if, condition(c))); else add(n, depth, W.else, '');
      inside(n.children, depth + 1); return;
    }
    if (n.component === 'BRANCH') {
      const o = obj(n.value);
      add(n, depth, W.forEach, o.jql ? W.branchJql(String(o.jql)) : n.type === 'jira.smart.values.branch' ? W.branchValue(cut(val(o.query))) : W.branch[String(o.relatedType)] ?? W.branchAny);
    } else if (n.component === 'CONDITION') add(n, depth, W.onlyIf, condition(n));
    else add(n, depth, W.then, action(n.type, n.value));
    for (const c of n.conditions ?? []) add(c, depth + 1, W.onlyIf, condition(c));
    inside(n.children, depth + 1);
  };
  add(l.trigger, 0, W.when, trigger(l.trigger));
  for (const c of l.trigger.conditions ?? []) add(c, 1, W.onlyIf, condition(c));
  inside(l.components, 0);
  return out;
}

/** Longest common subsequence: which entries of each list have a partner in the other one. */
export function align(a: string[], b: string[]): { a: boolean[]; b: boolean[] } {
  if (a.length * b.length > 1_000_000) return { a: a.map((x) => b.includes(x)), b: b.map((x) => a.includes(x)) }; // shortcut: ignores order above 1,000 steps each; stream the table if real rules get there
  const keepA = a.map(() => false), keepB = b.map(() => false);
  const t = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
    t[i]![j] = a[i] === b[j] ? t[i + 1]![j + 1]! + 1 : Math.max(t[i + 1]![j]!, t[i]![j + 1]!);
  for (let i = 0, j = 0; i < a.length && j < b.length;)
    if (a[i] === b[j]) { keepA[i++] = true; keepB[j++] = true; } else if (t[i + 1]![j]! >= t[i]![j + 1]!) i++; else j++;
  return { a: keepA, b: keepB };
}

export type Mark = 'removed' | 'added' | 'moved' | 'changed';
export function compareSteps(a: Step[], b: Step[]): { a: (Mark | undefined)[]; b: (Mark | undefined)[] } {
  const lead = (s: Step) => (s.lead === W.andIf || s.lead === W.orIf ? W.if : s.lead); // "And if" becomes "If" when the condition above it goes
  const id = (s: Step) => `${s.depth} ${lead(s)} ${s.key}`, k = align(a.map(id), b.map(id));
  const mark = (own: Step[], kept: boolean[], rest: Step[], alone: Mark) => own.map((s, i) => (kept[i] ? undefined
    : rest.some((o) => o.key === s.key) ? 'moved' : rest.some((o) => o.text === s.text) ? 'changed' : alone));
  return { a: mark(a, k.a, b.filter((_, j) => !k.b[j]), 'removed'), b: mark(b, k.b, a.filter((_, j) => !k.a[j]), 'added') };
}

// ---------- counterexamples ----------
const ANNOUNCE = 'Jira announces "work item updated"', REFETCH = 'Re-fetch work item data', NOTHING = 'Nothing happens', REQUEST = 'Send web request to ';

function effect(t: string): string {
  let m: RegExpExecArray | null;
  if (t === ANNOUNCE) return W.announce;
  if (t === REFETCH) return W.refetch;
  if (t === 'Send email') return W.email;
  if ((m = /^Run (\S+)$/.exec(t))) return action(m[1]!, null);
  if ((m = /^Set (\w+) to (.*)$/s.exec(t))) return W.set(field(m[1]!), cut(m[2]!));
  if ((m = /^Edit (\w+): /.exec(t))) return W.edit(field(m[1]!));
  if ((m = /^Transition to (.*)$/s.exec(t))) return W.moveTo(m[1]!);
  if ((m = /^Add comment "(.*)"$/s.exec(t))) return W.comment(cut(m[1]!));
  if ((m = /^Log "(.*)"$/s.exec(t))) return W.log(cut(m[1]!));
  return cut(t, 300);
}

/** When two effects read the same, the engine sends `type {settings}`: name the action and only the settings that differ. */
function raw(s: string): { type: string; value: Obj } | null {
  const m = /^([\w-]+(?:\.[\w:-]+)+) (\{.*\})$/s.exec(s);
  try { return m && { type: m[1]!, value: obj(JSON.parse(m[2]!)) }; } catch { return null; }
}
function told(s: string, others: string[]): string {
  const me = raw(s);
  if (!me) return effect(s);
  const twin = others.map(raw).find((o) => o?.type === me.type), show = (v: unknown) => cut(typeof v === 'string' ? v : JSON.stringify(v ?? null));
  const keys = twin ? [...new Set([...Object.keys(me.value), ...Object.keys(twin.value)])].filter((k) => show(me.value[k]) !== show(twin.value[k])) : [];
  const text = action(me.type, me.value);
  return keys.length ? W.withSettings(text, keys.map((k) => W.setting(k.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(), show(me.value[k]))).join(', ')) : text;
}

/** Every value the rules compare a field with, or null when we can't be sure we saw them all. */
function literals(name: string, logics: Logic[]): string[] | null {
  const found = new Set<string>(), id = name.replace(/[^\w]/g, '\\$&'), one = String.raw`(?:"[^"]*"|'[^']*'|[\w.-]+)`;
  let sure = true;
  const jql = (q: string) => {
    if (q.length > 2000) { sure = false; return; } // rule text is untrusted: keep the work small
    const uses = q.replace(/"[^"]*"|'[^']*'/g, '""').match(new RegExp(String.raw`(?<![\w.])${id}(?![\w.])`, 'gi'))?.length ?? 0;
    const known = [...q.matchAll(new RegExp(String.raw`(?<![\w."'])${id}\s*(?:!?=\s*(${one})|(?:not\s+)?in\s*\(\s*(${one}(?:\s*,\s*${one})*)\s*\))`, 'gi'))];
    if (uses !== known.length) sure = false;
    for (const m of known) for (const x of (m[1] ?? m[2] ?? '').match(new RegExp(one, 'g')) ?? []) found.add(x.replace(/^["']|["']$/g, ''));
  };
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!x || typeof x !== 'object') return;
    const o = x as Obj, c = o.type === 'jira.issue.condition' && o.value?.selectedField?.value === name ? String(o.value.comparison) : '';
    if (c === 'EQUALS' || c === 'NOT_EQUAL') found.add(val(o.value.compareValue)); else if (c && !/EMPTY$/.test(c)) sure = false;
    for (const [k, y] of Object.entries(o))
      if (typeof y === 'string' && (/jql$/i.test(k) || (k === 'value' && o.type === 'jira.jql.condition'))) jql(y); else walk(y);
  };
  logics.forEach((l) => walk([l.trigger, l.components]));
  return sure && found.size && found.size <= 6 ? [...found] : null;
}

function fact(g: Witness['given'][number], logics: Logic[]): string {
  // "priority (at first, as JQL sees it)": the engine adds the moment when one field is read twice
  const [, name = g.name, moment = ''] = /^([\w.]+(?: is empty)?)( \([^()]*\))$/.exec(g.name) ?? [];
  let m: RegExpExecArray | null;
  if (g.value === 'true' || g.value === 'false') {
    const yes = g.value === 'true';
    if ((m = /^(.*) is empty$/s.exec(name))) return cap((yes ? W.isEmpty : W.isntEmpty)(field(m[1]!))) + moment;
    if ((m = /^JQL: (.*)$/s.exec(name))) return (yes ? W.matches : W.noMatch)(m[1]!);
    if ((m = /^(.*) equals (.*)$/s.exec(name))) return cap((yes ? W.equal : W.notEqual)(m[1]!, m[2]!));
    return cap((yes ? W.yes : W.no)(name.replace(/^(?:\w+\.)+[\w:-]+/, component)));
  }
  const f = cap(field(name));
  if (g.value === 'empty') return W.isEmpty(f) + moment;
  if (g.value !== 'any other value') return W.is(f, g.value.replace(/^"(.*)"$/s, '$1')) + moment;
  const lits = literals(name, logics);
  return (lits ? W.isnt(f, lits.join(W.or)) : W.otherValue(f)) + moment;
}

export interface Effect { text: string; alone: boolean }
export interface Story { given: string[]; before: Effect[]; after: Effect[]; hidden: 'url' | 'value' | null; model: string }
/** The counterexample as a short story. An empty lane means that nothing happens. */
export function story(w: Witness, logics: Logic[]): Story {
  const quiet = (l: string[]) => l.filter((s) => s !== ANNOUNCE && s !== REFETCH && s !== NOTHING);
  let a = quiet(w.before), b = quiet(w.after);
  // Jira's own announcements are noise, unless they are the only difference.
  if (a.join('\0') === b.join('\0')) [a, b] = [w.before.filter((s) => s !== NOTHING), w.after.filter((s) => s !== NOTHING)];
  const k = align(a, b), alone = [a.filter((_, i) => !k.a[i]), b.filter((_, i) => !k.b[i])];
  const both = (p: (s: string) => boolean) => alone.every((l) => l.some(p));
  const lane = (l: string[], kept: boolean[], others: string[]): Effect[] => l.map((s, i) => ({ text: hide(told(s, kept[i] ? [] : others)), alone: !kept[i] }));
  return {
    given: w.given.map((g) => hide(fact(g, logics))), before: lane(a, k.a, alone[1]!), after: lane(b, k.b, alone[0]!), model: cap(w.model),
    hidden: both((s) => s.startsWith(REQUEST) && MARKS.test(s)) ? 'url' : both((s) => MARKS.test(s)) ? 'value' : null,
  };
}

// ---------- everything else ----------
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
