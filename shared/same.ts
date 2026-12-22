// shared/same.ts - what toLogic drops: two versions are only compared when the rest of the rule is the same too.
import type { Logic, Unknown } from './contracts';
import { isObj, toLogic, type RuleJson } from './envelope';
import { SMART } from './tokens';
import { Vault } from './vault';

/** Keys that do not change what a run does: identity, dates, who may see or edit the rule, labels. Same list as NEUTRAL in engine/src/ir.rs. */
const NEUTRAL = new Set(['id', 'idUuid', 'uuid', 'clientKey', 'name', 'description', 'state', 'created', 'updated', 'authorAccountId', 'authorKey', 'collaborators',
  'labels', 'tags', 'partitionId', 'checksum', 'currentVersionId', 'draftId', 'writeAccessType', 'readAccessType', 'editRestrictions', 'trigger', 'components']);
const UNORDERED = new Set(['projects', 'ruleScopeARIs']);
const canon = (v: unknown): string => Array.isArray(v) ? `[${v.map(canon).join()}]`
  : isObj(v) ? `{${Object.keys(v).filter((k) => v[k] != null).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join()}}` : JSON.stringify(v ?? null);
const readsRule = (r: RuleJson): boolean => (JSON.stringify([r.trigger, r.components]).match(SMART) ?? []).some((s) => s.includes('rule'));

/** Same scope, projects, actor, "allow rule trigger", error notice and any key we don't know? Call it on the WHOLE rules, before toLogic. */
export function sameEnvelope(a: RuleJson, b: RuleJson): { same: true } | { same: false; key: string } {
  let renamed = false;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const list = (v: unknown) => UNORDERED.has(k) && Array.isArray(v) ? v.map(canon).sort().join() : canon(v);
    if (list(a[k]) === list(b[k])) continue;
    if (!NEUTRAL.has(k)) return { same: false, key: k };
    if (k !== 'trigger' && k !== 'components') renamed = true;
  }
  return renamed && (readsRule(a) || readsRule(b)) ? { same: false, key: 'name' } : { same: true }; // {{rule.name}} prints it
}

/** Nobody else reacts to edits made by a rule. Only true for the full list of rules of the site; no rules = nothing known. */
export const quietSite = (rules: RuleJson[]): boolean => rules.length > 0 && rules.every((r) => r.canOtherRuleTrigger === false || r.state === 'DISABLED');

/**
 * The only way to prepare two versions of a rule for `verify`: whole rules in, one Vault for both sides, scope compared first.
 * If `stop` is set, that is the answer: do not call the engine.
 */
export function pair(before: RuleJson, after: RuleJson, vault = new Vault()): { before: Logic; after: Logic; vault: Vault; stop?: Unknown } {
  const out = { before: vault.mask(toLogic(before)), after: vault.mask(toLogic(after)), vault };
  const e = sameEnvelope(before, after);
  return e.same ? out : { ...out, stop: { verdict: 'unknown', reason: 'SCOPE_CHANGED', detail: `the rules do not share the same ${e.key}` } };
}
