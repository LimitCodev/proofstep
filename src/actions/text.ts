// src/actions/text.ts - rule text on its way to a language model.
import type { Cost, PathCost, Witness } from '../../shared/contracts';
import { toLogic, type RuleJson } from '../../shared/envelope';
import { Vault } from '../../shared/vault';

export const MAX_LIST = 20;
const MAX_TEXT = 4_000;

/** Rule text goes back to a language model: no links, no tokens, nothing invisible, and short. */
export const cleaner = (...rules: RuleJson[]) => {
  const vault = new Vault(), links: string[] = [];
  for (const r of rules) vault.mask(toLogic(r));   // learns secrets by their key; in an effect's text the key may be gone
  return (s: string, max = 300): string => {
    const whole = vault.scrub(s);                 // before cutting: half a secret would not be recognized
    const cut = whole.length > MAX_TEXT ? whole.slice(0, MAX_TEXT).replace(/\S*$/, '…') : whole; // never shows half a token
    const t = vault.hideTokens(cut)
      .replace(/\b[a-z][a-z0-9+.-]{0,30}:\/\/[^\s"'<>]+/gi, (url) => `[link ${(links.includes(url) ? links.indexOf(url) : links.push(url) - 1) + 1}]`)
      .replace(/~hidden:\d+~/g, '(hidden value)') // after the links: a mark may be part of one
      .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}]/gu, (c) => `\\u{${c.codePointAt(0)!.toString(16)}}`);
    return t.length > max ? `${t.slice(0, max)}…` : t;
  };
};
export type Clean = ReturnType<typeof cleaner>;

export function tidyWitness(w: Witness, clean: Clean): Witness {
  const list = (l: string[]) => [...l.slice(0, MAX_LIST).map((s) => clean(s)), ...(l.length > MAX_LIST ? [`and ${l.length - MAX_LIST} more`] : [])];
  const before = list(w.before), after = list(w.after);
  if (JSON.stringify(before) === JSON.stringify(after)) after.push('(differs from the original in a part that is hidden or shortened here)');
  return { given: w.given.slice(0, MAX_LIST).map((g) => ({ name: clean(g.name), value: clean(g.value) })), before, after, model: clean(w.model) };
}

const path = (c: PathCost): string => c.perItem ? `${c.base} + ${c.perItem} per item` : `${c.base}`;
export function steps(c: Cost | null | undefined): string {
  if (!c) return 'not counted: part of this rule is not supported';
  const low = path(c.cheapest), high = path(c.dearest);
  return `${c.atLeast ? 'at least ' : ''}${low === high ? low : `${low} to ${high}`}${c.cheapest.perItem || c.dearest.perItem ? '' : ' per run'}`;
}
