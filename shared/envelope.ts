// shared/envelope.ts - reads an export and takes from each rule only what the engine needs.
// Only erasable types: Node runs this file as is, and `tsc --strict` accepts it.
import type { Logic, Node } from './contracts';

export type Obj = Record<string, unknown>;
export interface RuleJson extends Obj { trigger: Node; components: Node[]; canOtherRuleTrigger?: boolean | null }
export type Parsed =
  | { ok: true; root: Obj; rules: RuleJson[]; shape: 'export' | 'api' | 'rule' }
  | { ok: false; code: 'NOT_JSON' | 'NOT_AN_AUTOMATION_EXPORT' };

export const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);

export const isRule = (r: unknown): r is RuleJson => isObj(r) && isObj(r.trigger) && Array.isArray(r.components);

export function parseExport(text: string): Parsed {
  let root: unknown;
  try { root = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { return { ok: false, code: 'NOT_JSON' }; }
  if (!isObj(root)) return { ok: false, code: 'NOT_AN_AUTOMATION_EXPORT' };
  // Two rules in one wrapper: we would check one and Jira, or a person, could read the other.
  if (['rules', 'rule', 'trigger'].filter((k) => k in root).length > 1) return { ok: false, code: 'NOT_AN_AUTOMATION_EXPORT' };
  if (Array.isArray(root.rules)) return { ok: true, root, rules: root.rules as RuleJson[], shape: 'export' }; // entries may be broken: check isRule
  if (isRule(root.rule)) return { ok: true, root, rules: [root.rule], shape: 'api' }; // { rule, connections }
  if (isRule(root)) return { ok: true, root, rules: [root], shape: 'rule' };
  return { ok: false, code: 'NOT_AN_AUTOMATION_EXPORT' };
}

/** Only what the engine needs. Names, authors, ids, scopes and tags stay in the browser. Never compare two rules through this alone: use `pair`. */
export const toLogic = (r: RuleJson): Logic => ({ trigger: r.trigger, components: r.components, canOtherRuleTrigger: r.canOtherRuleTrigger ?? null });
/** Puts edited rules back into whatever wrapper the user gave us. */
export const wrap = (p: Extract<Parsed, { ok: true }>, rules: RuleJson[]): unknown =>
  p.shape === 'export' ? { ...p.root, rules } : p.shape === 'api' ? { ...p.root, rule: rules[0] } : rules[0];
export const fromLogic = (r: RuleJson, l: Logic): RuleJson => ({ ...r, trigger: l.trigger, components: l.components });

const enc = new TextEncoder();
export function batch<T>(items: T[], maxBytes = 400 * 1024): ({ items: T[] } | { tooLarge: T })[] {
  const out: ({ items: T[] } | { tooLarge: T })[] = []; let cur: T[] = [], size = 2;
  for (const it of items) {
    const n = enc.encode(JSON.stringify(it)).length + 1;
    if (n > maxBytes) { out.push({ tooLarge: it }); continue; }
    if (size + n > maxBytes) { out.push({ items: cur }); cur = []; size = 2; }
    cur.push(it); size += n;
  }
  if (cur.length) out.push({ items: cur });
  return out;
}
