// evidence/generate/spelling.ts - the fields that rules use, in every way they can be written.
import type { Rng } from './rng';

// The same field and value are spelled in several ways on purpose: that is where a checker is tempted to assume too much.
export const FIELD: { ids: { type: string; value: string }[]; jql: string[]; id: string[]; name: string[] }[] = [
  { ids: [{ type: 'ID', value: 'priority' }, { type: 'NAME', value: 'Priority' }], jql: ['priority'], id: ['1', '2'], name: ['High', 'Low'] },
  { ids: [{ type: 'ID', value: 'issuetype' }], jql: ['issuetype', 'type'], id: ['10001', '10002'], name: ['Bug', 'Task'] },
  { ids: [{ type: 'ID', value: 'status' }], jql: ['status'], id: ['3'], name: ['Done', 'In Review'] },
  { ids: [{ type: 'ID', value: 'customfield_10080' }, { type: 'NAME', value: 'Team' }], jql: ['cf[10080]', 'Team'], id: ['10200', '10201'], name: ['Platform', 'Support'] },
  { ids: [{ type: 'ID', value: 'assignee' }], jql: ['assignee'], id: ['ana'], name: ['ana'] },
  { ids: [{ type: 'ID', value: 'resolution' }], jql: ['resolution'], id: ['5'], name: ['Unresolved', 'Fixed'] },
];
/** Exports carry names under type ID as well, so now and then the text is not of the declared kind. */
export const valuesOf = (f: (typeof FIELD)[number], type: string, r: Rng) => ((type === 'ID') !== r.chance(0.15) ? f.id : f.name);
export const quote = (v: string) => (/^[\w-]+$/.test(v) ? v : `"${v}"`);
