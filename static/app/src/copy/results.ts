import type { Outcome } from '../../../../shared/contracts';
import { n, rules } from './count';

export const OUTCOME: Record<Outcome, string> = {
  optimized: 'Fewer steps, proven', already_minimal: 'Already minimal', kept: 'Kept: not proven', not_analyzed: 'Not analyzed',
};

export const results = {
  back: 'Start over', count: rules,
  sample: 'Sample data. These rules were written to show rewrites.',
  broken: (x: number) => (x === 1 ? "One entry in this file isn't a rule, so we skipped it." : `${n(x)} entries in this file aren't rules, so we skipped them.`),
  loading: (t: number) => `Checking ${rules(t)}`, done: (d: number, t: number) => `${n(d)} of ${n(t)} done`, cancel: 'Cancel',
  partial: (d: number, t: number) => `${n(d)} of ${rules(t)} checked`,
  dropped: (x: number) => (x === 1 ? "1 couldn't be checked because the connection dropped. It stays as it is." : `${n(x)} couldn't be checked because the connection dropped. They stay as they are.`),
  stopped: 'You stopped the check. The other rules stay as they are.', resume: (x: number) => `Check the other ${rules(x)}`, retry: (x: number) => `Retry ${rules(x)}`,
  failed: "We couldn't check your rules", failedBody: "The checker isn't available right now. Your file wasn't changed.", tryAgain: 'Try again',
  nothing: 'Nothing to shorten', nothingBody: (x: number) => `We found no rewrite we could prove for ${x === 1 ? 'this rule' : `these ${n(x)} rules`}.`,
  tally: (o: Outcome, x: number) => ({
    optimized: `${rules(x)} ${x === 1 ? 'uses' : 'use'} fewer steps`, kept: `${n(x)} kept`, already_minimal: `${n(x)} already minimal`, not_analyzed: `${n(x)} not analyzed`,
  })[o],
  filter: 'Filter by name', show: 'Show', showing: { all: 'All', optimized: 'Fewer steps', kept: 'Kept', not_analyzed: 'Not analyzed' },
  table: 'Rules in this file, largest saving first', include: 'Include', rule: 'Rule', steps: 'Steps per run', result: 'Result',
  includeRule: (name: string) => `Include ${name}`, notChecked: 'Not checked', none: 'No rule matches this filter.', change: (a: string, b: string) => `${a} → ${b}`,
  selected: (x: number) => `${rules(x)} selected`, prepare: 'Prepare download', jump: 'Go to download',
  preparing: (d: number, t: number) => `Checking the final file… ${n(d)} of ${n(t)}`,
  ready: (x: number) => (x === 1 ? 'The rule in the final file is proven.' : `All ${rules(x)} in the final file are proven.`),
  leftOut: (x: number) => (x === 1 ? 'One rule changed while we built the file, so we left it out.' : `${rules(x)} changed while we built the file, so we left them out.`),
  noneLeft: 'No rule could be proven again in the final file, so there is nothing to download.',
  prepFailed: "We couldn't check the final file, so there is nothing to download yet.",
  download: (x: number) => `Download ${rules(x)}`, suffix: ' · fewer steps', fileName: 'proofstep-fewer-steps.json',
  before: 'Before you turn anything on',
  next: [
    'In Automation flows, select More actions (…), then Import flows. Pick this file.',
    'The new rules arrive turned off. Open one and compare it with the original.',
    'Turn off the original first, then turn on the new one. If both are on, actions run twice.',
    'Keep the original until the new rule has run for real.',
  ],
  pages: 'Pages', previousPage: 'Previous', nextPage: 'Next', page: (a: number, b: number, t: number) => `${n(a)} to ${n(b)} of ${n(t)}`,
};
