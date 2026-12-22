// What each side of Check a rewrite holds: a text, and the export it was picked from.
import { useMemo } from 'react';
import type { Logic } from '../../../shared/contracts';
import { toLogic, type RuleJson } from '../../../shared/envelope';
import type { Vault } from '../../../shared/vault';
import { pretty, readText, sameName, type FileError, type Read, type Source } from './read';

/** `text` always holds one rule. `rules` is the export it was picked from, when there was more than one. */
export interface Side { text: string; rules: RuleJson[]; pick: number | null; guessed: boolean; json: boolean; bad: FileError | null }
export const emptySide: Side = { text: '', rules: [], pick: null, guessed: false, json: false, bad: null };
export type Key = 'before' | 'after';
export type Sides = Record<Key, Side>;
const other = (k: Key): Key => (k === 'before' ? 'after' : 'before');

/** Puts a rule file on one side. An export with several rules fills an empty other side too. */
export function load(s: Sides, k: Key, src: Source): Sides {
  if (src.rules.length === 1) return { ...s, [k]: { ...emptySide, text: pretty(src.rules[0]) } };
  const side = { ...emptySide, rules: src.rules }, o = s[other(k)];
  return { ...s, [k]: side, [other(k)]: o.text || o.rules.length ? o : side };
}
/** Picks a rule. While nobody chose on the other side, it proposes the rule with the same name there. */
export function pickRule(s: Sides, k: Key, i: number | null): Sides {
  const side = s[k], r = i === null ? undefined : side.rules[i], o = s[other(k)];
  const next = { ...s, [k]: { ...side, pick: i, guessed: false, text: r ? pretty(r) : '', bad: null } };
  const j = r && o.rules.length && (o.guessed || (o.pick === null && !o.text)) ? sameName(o.rules, r) : null;
  return j === null ? next : { ...next, [other(k)]: { ...o, pick: j, guessed: true, text: pretty(o.rules[j]) } };
}

export function useRule(side: Side, vault: Vault): { read: Read | null; rule: RuleJson | null; logic: Logic | null } {
  return useMemo(() => {
    const read = side.text.trim() ? readText(side.text) : null, rule = read?.ok ? read.source.rules[0]! : null;
    return { read, rule, logic: rule && vault.mask(toLogic(rule)) };
  }, [side.text, vault]);
}
