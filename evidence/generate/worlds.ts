// evidence/generate/worlds.ts - concrete sites that use the values two rules mention.
import type { Json, Logic, Node } from '../../shared/contracts';
import { fieldId, KNOWN, NEVER_EMPTY } from '../interpreter/fields';
import { parseJql } from '../interpreter/jql';
import type { Fields, Item, Option, World } from '../interpreter/types';
import { Rng } from './rng';

const isJql = (n?: Node) => n?.type === 'jira.jql.condition';
export interface Vocabulary { names: string[]; ids: string[]; literals: Map<string, { how: string; text: string }[]> }   // keyed by field reference
export function vocabulary(...rules: Logic[]): Vocabulary {
  const literals: Vocabulary['literals'] = new Map(), add = (ref: string, how: string, text?: string) => { const k = ref.toLowerCase(), l = literals.get(k) ?? []; if (text !== undefined && !l.some((x) => x.how === how && x.text === text)) l.push({ how, text }); literals.set(k, l); };
  const jql = (s: string) => { const walk = (q: ReturnType<typeof parseJql>): void => { if (q.op === 'and' || q.op === 'or') q.of.forEach(walk); else if (q.op === 'not') walk(q.of); else if ('values' in q) { add(q.field, 'JQL'); q.values.forEach((v) => add(q.field, 'JQL', v)); } }; try { walk(parseJql(s.replace(/\{\{.*?\}\}/g, 'High'))); } catch { /* unreadable: the interpreter reports it */ } };
  const walk = (n: Node) => {
    const v = (n.value ?? {}) as Record<string, never>;
    if (typeof n.value === 'string' && isJql(n)) jql(n.value);
    if (typeof (v as { jql?: Json }).jql === 'string') jql(v.jql);
    if (n.type === 'jira.lookup.issues') jql((v.query as { value: string }).value);
    if (n.type === 'jira.issue.condition') { const c = v.compareValue as { type: string; value: string } | null, ref = (v.selectedField as { value: string }).value; add(ref, 'ID'); if (c && c.value) (v.comparison === 'ONE_OF' ? JSON.parse(c.value) as string[] : [c.value]).forEach((t) => add(ref, c.type, t)); }
    // `{{issue.priority.name}} equals High`: some site must have a priority called High.
    if (n.type === 'jira.comparator.condition') { const f = /^\{\{issue\.(?:latest\.)?(\w+)(?:\.name)?\}\}$/.exec(String(v.first)); if (f && v.second && !String(v.second).includes('{{')) add(f[1], 'NAME', v.second); }
    for (const o of ((v as { operations?: { field: { value: string }; value: { type?: string; value?: string } | null }[] }).operations ?? [])) { add(o.field.value, 'ID'); if (o.value?.type) add(o.field.value, o.value.type, o.value.value); }
    if (n.type === 'jira.issue.transition') { const d = v.destinationStatus as { type: string; value: string }; add('status', d.type, d.value); }
    n.conditions?.forEach(walk); n.children?.forEach(walk);
  };
  for (const r of rules) { walk(r.trigger); r.components.forEach(walk); }
  add('priority', 'NAME', 'High'); add('status', 'NAME', 'Done');
  const refs = [...literals.keys()], blank = { customNames: {} } as World;
  return { names: refs.filter((x) => fieldId(blank, x) === undefined && x !== 'statuscategory'), ids: refs.flatMap((x) => (/^customfield_/.test(fieldId(blank, x) ?? '') ? [fieldId(blank, x)!] : [])), literals };
}
export function makeWorld(v: Vocabulary, seed: number): World {
  const r = new Rng(seed), customNames: Record<string, string> = {};
  for (const n of v.names) customNames[n] = r.chance(0.7) && v.ids.length ? r.pick(v.ids) : `customfield_9${v.names.indexOf(n)}`;
  const w: World = { seed, customNames, options: {}, trigger: { key: 'T-1', fields: {}, index: {} }, items: [] };
  for (const [ref, lits] of v.literals) {
    const id = fieldId(w, ref); if (id === undefined) continue;
    const all = (w.options[id] ??= []);
    // An id and a name in the rule may or may not be the same option of this site.
    for (const l of [...lits].sort(() => r.next() - 0.5)) {
      const slot: keyof Option = l.how === 'ID' ? (/^\d+$/.test(l.text) || id === 'assignee' ? 'id' : 'name') : l.how === 'NAME' ? 'name' : /^\d+$/.test(l.text) ? r.pick(['id', 'id', 'name'] as const) : id === 'project' ? r.pick(['key', 'name'] as const) : 'name';
      if (all.some((o) => o[slot] === l.text)) continue;
      const free = all.filter((o) => o[slot] === undefined || o[slot]!.startsWith('?'));
      if (free.length && r.chance(0.5)) r.pick(free)[slot] = l.text; else all.push({ id: `?${all.length}`, name: `?name ${all.length}`, [slot]: l.text });
    }
  }
  for (const id of new Set([...KNOWN.filter((k) => ['priority', 'resolution', 'duedate', ...NEVER_EMPTY].includes(k)), ...Object.keys(w.options)])) (w.options[id] ??= []).push({ id: `?other ${id}`, name: `?another ${id}` });
  const empty = r.pick([0.1, 0.3]), fields = (): Fields => Object.fromEntries(Object.entries(w.options).map(([id, o]) => [id, !NEVER_EMPTY.includes(id) && r.chance(empty) ? [] : [r.pick(o)]]));
  const item = (key: string): Item => { const f = fields(); return { key, fields: f, index: r.chance(0.5) ? { ...f } : { ...f, ...Object.fromEntries(Object.entries(fields()).filter(() => r.chance(0.4))) } }; };
  w.trigger = item('T-1');
  for (let i = r.pick([0, 1, 2, 3, 4]); i > 0; i--) w.items.push(item(`B-${i}`));
  return w;
}
