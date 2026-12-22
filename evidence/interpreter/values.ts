// evidence/interpreter/values.ts - smart values.
import type { Json, Node } from '../../shared/contracts';
import { Base, type Flow } from './base';
import { fieldId } from './fields';
import { canon, hash } from './hash';
import { no } from './types';

export class Values extends Base {
  protected render(text: string, f: Flow, n: Node | null): string {
    if (!text.includes('{{')) return text;
    return text.replace(/\{\{(.*?)\}\}/gs, (_, inner: string) => {
      const [path, fallback] = inner.split('|', 2), out = this.smart(path.trim(), f, n);
      return out === '' && fallback !== undefined ? fallback.replace(/^"|"$/g, '') : out;
    });
  }
  protected smart(path: string, f: Flow, n: Node | null): string {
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
  protected deep(v: Json | undefined, f: Flow, n: Node): Json {
    if (typeof v === 'string') return this.render(v, f, n);
    if (Array.isArray(v)) return v.map((x) => this.deep(x, f, n));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, this.deep(x, f, n)]));
    return v ?? null;
  }
}
