// evidence/interpreter/jql.ts - the part of JQL that this interpreter reads.
import { no } from './types';

export type Jql = { op: 'and' | 'or'; of: Jql[] } | { op: 'not'; of: Jql } | { op: 'in' | 'not in' | 'empty' | 'not empty'; field: string; values: string[] } | { op: 'opaque'; text: string };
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
/** Atlassian documents NOT field = value as field != value, which does not return empty fields. */
export function negate(q: Jql): Jql {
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
