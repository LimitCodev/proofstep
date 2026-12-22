import type { RewriteId, Warning } from '../../../../shared/contracts';
import { n } from './count';

export const rule = {
  back: 'All rules', perRun: (a: string, b: string) => `${a === b ? a : `${a} → ${b}`} steps per run`, free: 'Runs with no action are free',
  before: 'Before', after: 'After', now: 'What it does', changed: 'What changed', why: "Why it's the same",
  cases: (c: number) => `We checked ${n(c)} ${c === 1 ? 'case, which covers' : 'cases, which cover'} every value this rule can tell apart.`,
  kept: "A shorter version exists, but we couldn't prove it does the same thing. Keep your original.",
  minimal: 'We know no rewrite that would remove a step from this rule.',
  unused: "Rewrites we didn't use", copy: 'Copy new rule JSON', copied: 'Copied', copyFailed: 'The browser blocked the copy. Select the text here instead.',
  json: 'New rule JSON', notes: 'Good to know',
  saves: (base: number, item: number) => `saves ${item ? `${base ? `${n(base)} + ` : ''}${n(item)} per item` : n(base)}`,
  rewrite: {
    'lift-condition': 'Moved 1 condition into the trigger', 'drop-redundant': 'Removed a condition that was always true here',
    'flatten-if': 'Replaced a one-path If with a plain condition', 'merge-jql': 'Joined 2 JQL conditions into one',
    'push-to-branch-jql': 'Moved a condition into the branch search', 'merge-edits': 'Merged 2 edits into one',
  } as Record<RewriteId, string>,
  idea: {
    'lift-condition': 'Move a condition into the trigger', 'drop-redundant': 'Remove a condition', 'flatten-if': 'Replace an If with a plain condition',
    'merge-jql': 'Join JQL conditions', 'push-to-branch-jql': 'Move a condition into the branch search', 'merge-edits': 'Merge two edits',
  } as Record<RewriteId, string>,
  warning: {
    INCOMING_WEBHOOK: 'This rule starts from a webhook. The imported copy may get a new URL, so update whoever calls it.',
    HAS_CONNECTION: 'This rule uses a connection. Check it after importing.',
    TRIGGERS_OTHER_RULES: 'This rule can start other rules. We only checked this one.',
    OPAQUE_COMPONENT: "We don't look inside some of these steps. Both versions must run them the same way.",
  } as Record<Warning, string>,
};
