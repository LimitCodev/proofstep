// A counterexample as a short story: the situation, and what each version does in it.
import type { Logic, Witness } from '../../../../shared/contracts';
import { words as W } from '../copy/words';
import { align } from './compare';
import { fact } from './facts';
import { cap, cut, field, hide, MARKS, obj, type Obj } from './names';
import { action } from './steps';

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
