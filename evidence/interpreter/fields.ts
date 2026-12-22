// evidence/interpreter/fields.ts - names of fields, and when a value is the one a rule names.
import type { Option, Reading, World } from './types';

const SYSTEM: Record<string, string> = { type: 'issuetype', 'issue type': 'issuetype', 'work type': 'issuetype', 'due date': 'duedate', due: 'duedate', 'fix versions': 'fixversions', fixversion: 'fixversions', component: 'components' };
export const KNOWN = ['project', 'issuetype', 'status', 'priority', 'resolution', 'assignee', 'reporter', 'summary', 'description', 'duedate', 'labels', 'components', 'fixversions'];
export const TEXT = ['summary', 'description', 'duedate'];
/** Every work item has these. */
export const NEVER_EMPTY = ['project', 'issuetype', 'status'];
export const MULTI = ['labels', 'components', 'fixversions'];
/** Field id for a reference by id or by name; undefined when this site has no such field. */
export function fieldId(w: World, ref: string): string | undefined {
  const r = ref.toLowerCase();
  const cf = /^cf\[(\d+)\]$/.exec(r); if (cf) return `customfield_${cf[1]}`;
  if (/^customfield_\d+$/.test(r)) return r;
  const s = SYSTEM[r] ?? r;
  return KNOWN.includes(s) ? s : w.customNames[r];
}
export const same = (a: string, b: string, r: Reading) => a === b || (r.ignoreCase && a.toLowerCase() === b.toLowerCase());
export const matches = (o: Option, how: string, text: string, r: Reading) =>
  how !== 'JQL' && r.textDecidesKind ? (/^\d+$/.test(text) ? o.id === text : same(o.name, text, r)) : how === 'ID' ? o.id === text : how === 'NAME' ? same(o.name, text, r) : o.id === text || same(o.name, text, r) || (o.key !== undefined && same(o.key, text, r));
