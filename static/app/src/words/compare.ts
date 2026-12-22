// Which steps two versions of a rule share.
import { words as W } from '../copy/words';
import type { Step } from './steps';

/** Longest common subsequence: which entries of each list have a partner in the other one. */
export function align(a: string[], b: string[]): { a: boolean[]; b: boolean[] } {
  if (a.length * b.length > 1_000_000) return { a: a.map((x) => b.includes(x)), b: b.map((x) => a.includes(x)) }; // shortcut: ignores order above 1,000 steps each; stream the table if real rules get there
  const keepA = a.map(() => false), keepB = b.map(() => false);
  const t = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
    t[i]![j] = a[i] === b[j] ? t[i + 1]![j + 1]! + 1 : Math.max(t[i + 1]![j]!, t[i]![j + 1]!);
  for (let i = 0, j = 0; i < a.length && j < b.length;)
    if (a[i] === b[j]) { keepA[i++] = true; keepB[j++] = true; } else if (t[i + 1]![j]! >= t[i]![j + 1]!) i++; else j++;
  return { a: keepA, b: keepB };
}

export type Mark = 'removed' | 'added' | 'moved' | 'changed';
export function compareSteps(a: Step[], b: Step[]): { a: (Mark | undefined)[]; b: (Mark | undefined)[] } {
  const lead = (s: Step) => (s.lead === W.andIf || s.lead === W.orIf ? W.if : s.lead); // "And if" becomes "If" when the condition above it goes
  const id = (s: Step) => `${s.depth} ${lead(s)} ${s.key}`, k = align(a.map(id), b.map(id));
  const mark = (own: Step[], kept: boolean[], rest: Step[], alone: Mark) => own.map((s, i) => (kept[i] ? undefined
    : rest.some((o) => o.key === s.key) ? 'moved' : rest.some((o) => o.text === s.text) ? 'changed' : alone));
  return { a: mark(a, k.a, b.filter((_, j) => !k.b[j]), 'removed'), b: mark(b, k.b, a.filter((_, j) => !k.a[j]), 'added') };
}
