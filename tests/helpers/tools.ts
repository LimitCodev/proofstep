// tests/helpers/tools.ts - the three tools called with text, and small rules to call them with.
import { readFileSync } from 'node:fs';
import type { ExplainCostOut, OptimizeRuleOut, VerifyRuleOut } from '../../shared/tool-contracts';
import type { RuleJson } from '../../shared/envelope';
import { explainCost, optimizeRule, verifyRule } from '../../src/index';

export const fixture = (f: string) => JSON.parse(readFileSync(`fixtures/${f}.json`, 'utf8'));
export const rules: RuleJson[] = fixture('sample-export').rules, tempting = fixture('tempting-rewrite');
export const text = (x: unknown) => JSON.stringify(x);
export const escalate = rules[2]!;
export const verify = (a: string, b: string) => verifyRule({ original_rule: a, candidate_rule: b, context: { cloudId: 'x' } }) as VerifyRuleOut;
export const cost = (rule: string, monthly_runs?: unknown) => explainCost({ rule, monthly_runs }) as ExplainCostOut;
export const optimize = (rule: string) => optimizeRule({ rule }) as OptimizeRuleOut;
export const node = (id: string, component: string, type: string, value: unknown) => ({ id, component, type, schemaVersion: 1, value, children: [], conditions: [] });
export const comment = (value: unknown) => node('9', 'ACTION', 'jira.issue.comment', value);
export const hook = (id: string, url: string) => node(id, 'ACTION', 'jira.issue.outgoing.webhook', { url });
export const made = (...components: unknown[]) => ({ ...escalate, trigger: node('1', 'TRIGGER', 'jira.issue.event.trigger:created', {}), components }) as unknown as RuleJson;
