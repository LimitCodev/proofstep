// Rule JSON and engine answers, in the words a Jira admin uses. A raw mark of a hidden secret is never shown.
import { words as W } from '../copy/words';

export type Obj = Record<string, any>;
export const MARKS = /~hidden:\d+~/;
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const cut = (s: string, max = 90) => { const t = s.replace(/\\n|\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };
/** Smart values after the mark stay: they are not secret, and they may be the difference. */
export const hide = (s: string) => s.replace(/~hidden:\d+~/g, W.hidden);

export const field = (id: string): string => W.field[id] ?? (/^customfield_\d+$/.test(id) ? W.customField(id.slice(12)) : id);
/** "com.example.marketplace.page-oncall" is shown as "Page oncall". */
export const component = (type: string): string => cap((type.split(/[.:]/).filter(Boolean).pop() ?? type).replace(/[-_]+/g, ' '));

export const val = (v: any): string => {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map(val).join(W.or);
  if (typeof v === 'object') return v.type === 'COPY' ? W.fromTrigger : val(v.value);
  try { return typeof v === 'string' && v.startsWith('[') ? val(JSON.parse(v)) : String(v); } catch { return String(v); }
};
export const obj = (v: unknown): Obj => (v && typeof v === 'object' ? v : {});
