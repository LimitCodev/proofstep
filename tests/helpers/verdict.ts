// tests/helpers/verdict.ts - a rule around one value, and what the checker says about two of them.
import { pair } from '../../shared/same';
import type { RuleJson } from '../../shared/envelope';
import { Vault } from '../../shared/vault';
import { verify } from '../../src/adapt';

export const rule = (value: object): RuleJson => ({
  id: 1, name: 'r', projects: [], canOtherRuleTrigger: false,
  trigger: { id: 't', component: 'TRIGGER', type: 'jira.issue.event.trigger:created', value: {} },
  components: [{ id: '1', component: 'ACTION', type: 'jira.issue.outgoing.webhook', schemaVersion: 1, value: value as never, children: [], conditions: [] }],
});
export const verdict = (a: RuleJson, b: RuleJson, vault?: Vault) => { const p = pair(a, b, vault); return (p.stop ?? verify(p.before, p.after)).verdict; };
