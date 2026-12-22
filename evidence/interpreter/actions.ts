// evidence/interpreter/actions.ts - what each action does to the item, and what others see of it.
import type { Json, Node } from '../../shared/contracts';
import type { Flow } from './base';
import { Conditions } from './conditions';
import { fieldId, matches, NEVER_EMPTY, TEXT } from './fields';
import { canon, hash } from './hash';
import { no, type Effect, type Fields, type Item, type Option } from './types';

const FREE = ['codebarrel.action.log', 'jira.create.variable', 'jira.lookup.issues', 'jira.issue.refresh.issue', 'jira.create.lookup.table'];
const SENDS = ['jira.issue.comment', 'jira.issue.outgoing.webhook', 'jira.issue.outgoing.email', 'slack.notification', 'msteams.notification', 'jira.issue.create'];
export class Actions extends Conditions {
  protected effects: Effect[] = []; protected log: string[] = [];
  protected beforeLast = 1;                        // `past` without the last effect
  protected acted = false;
  protected action(n: Node, f: Flow): void {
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
  protected silentSet: Fields | null = null;
  protected effect(f: Flow, what: string, detail: string, silent: Fields | null): void {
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
  protected scramble(item: Item, p: number): void {
    if (!this.chance(p, 'react', this.past)) return;
    const ids = Object.keys(item.fields), id = ids[hash(this.w.seed, 'which', this.past) % ids.length];
    this.now(item)[id] = this.pick(id, this.past);
  }
  protected pick(id: string, salt: string | number): Option[] { const all = this.w.options[id] ?? [], k = hash(this.w.seed, 'pick', id, salt) % (all.length + (NEVER_EMPTY.includes(id) ? 0 : 1)); return k < all.length ? [all[k]] : []; }
  protected option(id: string, how: string, text: string): Option {
    return this.w.options[id]?.find((o) => matches(o, how, text, { ...this.r, ignoreCase: false })) ?? (TEXT.includes(id) ? { id: text, name: text } : { id: how === 'ID' ? text : `new:${text}`, name: text });
  }
  protected values(ref: string, v: Json, f: Flow, n: Node): Option[] {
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
