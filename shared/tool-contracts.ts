// shared/tool-contracts.ts - what the Rovo and MCP tools answer: flat JSON, short, most useful first.
import type { FindingCode, Severity } from './review-text';
import type { AssumptionId, ErrorCode, Proof, RewriteId, UnknownReason, Witness } from './contracts';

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
export interface ReviewRuleOut extends ActionBase {
  summary: string; checked_for: string[]; limits: string;
  findings: { code: FindingCode; severity: Severity; title: string; why: string; fix: string; component: { id: string; type: string } }[];
}
