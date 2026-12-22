// shared/contracts.ts - the only file every package imports. No runtime code except constants.
export const LIMITS = {
  fileBytes: 5 * 1024 * 1024,   // Atlassian's own import limit
  batchBytes: 400 * 1024,       // invoke() allows 500 KB per request
  actionChars: 60_000,          // one rule per action input
  chatChars: 6_000,             // rule JSON that may travel in rovo.open()
  concurrency: 3,
  rulesPerFile: 5_000,
} as const;

// ---------- rule JSON as exported by Jira (only the parts we touch) ----------
export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export interface Node { id?: string; component: string; type: string; schemaVersion?: number; value?: Json;
  children?: Node[] | null; conditions?: Node[] | null; [k: string]: unknown }
/** What leaves the browser: no rule name, author, ids, scope or tags. Secrets replaced by ~hidden:n~. */
export interface Logic { trigger: Node; components: Node[]; canOtherRuleTrigger: boolean | null }

// ---------- results (the engine returns exactly these shapes) ----------
/** Billed steps of one path. `perItem` is multiplied by the items a branch selects. A run with no action is free. */
export interface PathCost { base: number; perItem: number }
export interface Cost {
  pricingModel: string;                       // "2026-11-05"
  cheapest: PathCost; dearest: PathCost;      // over paths that perform at least one action
  free: boolean;                              // true if some path performs no action (0 billed steps)
  byComponent: { id: string; type: string; steps: 0 | 1; perItem: boolean; note?: string }[];   // id is "" when the export has none
  atLeast: boolean;                           // true if an opaque action may bill more than counted
}
export type UnknownReason =
  | 'UNSUPPORTED_COMPONENT'                   // a component or nesting we don't know
  | 'UNSUPPORTED_VALUE'                       // a key or value we don't interpret changed, or one value is written in two ways
  | 'TOO_MANY_CASES' | 'OUT_OF_BUDGET'
  | 'TRIGGER_CHANGED'                         // another event, filter or connection in the trigger
  | 'SCOPE_CHANGED'                           // projects, actor, "allow rule trigger"...: decided by sameEnvelope() or by the engine
  | 'TIME_DEPENDENT';                         // {{now}}, or the result depends on what changes between steps
export interface Witness {                    // a concrete situation where both rules differ. before and after are never equal
  given: { name: string; value: string }[];   // "priority" = "High"; also "any other value", "empty", "true", "false"
  before: string[]; after: string[];          // effects, in order; ["Nothing happens"] when there are none
  model: string;                              // which reading of Jira was used, in plain English
}
export type AssumptionId = 'no-concurrent-edit' | 'trigger-sees-same-data' | 'branch-items-stable' | 'edits-succeed';
export type Proof =
  | { verdict: 'proven'; cases: number; models: number; assumptions: AssumptionId[] }   // models: 1 to 32 readings of Jira
  | { verdict: 'refuted'; witness: Witness }
  | { verdict: 'unknown'; reason: UnknownReason; componentId?: string; detail: string };
export type Unknown = Extract<Proof, { verdict: 'unknown' }>;

export type RewriteId = 'lift-condition' | 'merge-jql' | 'push-to-branch-jql' | 'merge-edits' | 'drop-redundant' | 'flatten-if';
/** Component ids. `changed` includes components that only moved. `saves`: the most it saves in one case. */
export interface Rewrite { id: RewriteId; removed: string[]; added: string[]; changed: string[]; saves: PathCost }
/** A tempting rewrite that the checker refused. Shown to the user on purpose. Refuted ones come first. */
export interface Refused { id: RewriteId; touches: string[]; proof: Extract<Proof, { verdict: 'refuted' | 'unknown' }> }
/** A rewrite that was not tried, with the reason in English. */
export interface Skipped { id: RewriteId; touches: string[]; why: string }

export type Outcome =
  | 'optimized'        // smaller and proven
  | 'already_minimal'  // nothing to remove among known rewrites
  | 'kept'             // a smaller version exists but was not proven
  | 'not_analyzed';    // the rule itself is outside the supported subset: `proof` says why
export interface RuleResult {
  ref: number; outcome: Outcome;
  before?: Cost; after?: Cost;                // absent when 'not_analyzed'; equal unless 'optimized'
  logic?: Logic;                              // present only when 'optimized'
  rewrites: Rewrite[]; refused: Refused[]; skipped: Skipped[];
  proof?: Proof;                              // absent only when 'already_minimal'
  opaque: { id: string; type: string }[];     // components treated as black boxes
  warnings: Warning[];
}
export type Warning = 'INCOMING_WEBHOOK' | 'HAS_CONNECTION' | 'TRIGGERS_OTHER_RULES' | 'OPAQUE_COMPONENT';

// ---------- resolvers: invoke(name, payload) ----------
// `deferred`: refs not reached before the 12 s soft limit. The browser sends them again in a new batch.
export type ErrorCode =
  | 'INVALID_INPUT' | 'TOO_LARGE' | 'NOT_A_RULE' | 'MORE_THAN_ONE_RULE' | 'OUT_OF_BUDGET'
  | 'ENGINE_CRASH' | 'ENGINE_UNAVAILABLE' | 'INTERNAL';
export type Reply<T> = { ok: true; data: T; engine: string; ms: number } | { ok: false; error: ErrorCode; ref?: number };

export interface Resolvers {
  analyzeBatch: { in: { v: 1; items: { ref: number; logic: Logic }[] }; out: Reply<{ results: RuleResult[]; deferred: number[] }> };
  verifyBatch: { in: { v: 1; pairs: { ref: number; before: Logic; after: Logic }[] }; out: Reply<{ results: { ref: number; proof: Proof }[]; deferred: number[] }> };
  explain: { in: { v: 1; logic: Logic }; out: Reply<Explained> };
  health: { in: { v: 1 }; out: Reply<{ backend: 'wasm' | 'asmjs'; node: string; arch: string; firstCallMs: number }> };
}
export interface Explained { cost: Cost | null; opaque: RuleResult['opaque'] }   // null: outside the supported subset

// ---------- Rovo / MCP actions: flat JSON, short, most useful first ----------
interface ActionBase { engine: string; components_seen: number; unsupported: { id: string; type: string }[] }
export interface ActionError { error: ErrorCode; hint: string }
export interface VerifyRuleOut extends ActionBase {
  verdict: Proof['verdict']; summary: string;
  steps: { original: string; candidate: string };        // "6 to 9 per run", "3 + 2 per item"
  counterexample?: Witness; reason?: UnknownReason; assumptions: AssumptionId[];
  cases_checked?: number; certificate?: string;          // sha256(before \0 after \0 engine), only when proven
}
export interface ExplainCostOut extends ActionBase {
  steps_per_run: string; free_when: string | null; top_components: { id: string; type: string; why: string }[];
  monthly?: { runs: number; min_steps: number; max_steps: number; extra_steps_price_usd_per_1000: 0.5 };
  assumptions: string[];
}
export interface OptimizeRuleOut extends ActionBase {
  changed: boolean; summary: string; steps: { original: string; optimized: string };
  rule: string;                                          // full rule JSON in the wrapper it came in
  rewrites: { id: RewriteId; saves: string }[]; refused: { id: RewriteId; why: string }[];
  certificate?: string; next: string;
}

// ---------- engine ABI: one JSON string in, one out ----------
// `budget` = cases one call may explore (default 3,000,000). `quietSite` = quietSite(all rules of the export); without it merge-edits is refuted.
export type EngineIn =
  | { op: 'analyze'; logic: Logic; budget?: number; quietSite?: boolean }
  | { op: 'verify'; before: Logic; after: Logic; budget?: number; quietSite?: boolean }
  | { op: 'explain'; logic: Logic; budget?: number }
  | { op: 'version' };
export interface EngineResult { analyze: Omit<RuleResult, 'ref'>; verify: Proof; explain: Explained; version: { engine: string; pricingModel: string } }
export type EngineOut<T> = { ok: true; version: string; result: T } | { ok: false; error: 'BAD_INPUT' | 'NOT_A_RULE' };
