// The answer of the checker and everything around it: the verdict, the case it found and what it assumes.
import type { AssumptionId, Proof, UnknownReason } from '../../../../shared/contracts';
import { n } from './count';

export const VERDICT: Record<Proof['verdict'], string> = { proven: 'Same result', refuted: 'Not the same', unknown: "We can't tell" };
export const MODEL_LIMIT = "This is a proof against our model of Jira Automation, not Atlassian's code. It doesn't cover timing, permissions or actions that fail.";

export const lanes = {
  given: 'Given', before: 'Original', after: 'Rewrite', nothing: 'Nothing happens',
  missing: 'missing from the rewrite', extra: 'only in the rewrite', always: 'Any work item that starts the rule',
  hiddenUrl: 'The web request URL changed (hidden).', hiddenValue: 'A hidden value changed, such as a URL, a token or a header.',
  reading: 'How we read Jira for this case',
};

export const proof = {
  assumes: 'What this proof assumes',
  assumption: {
    'no-concurrent-edit': 'Nobody else edits the work item between two steps of the same run.',
    'trigger-sees-same-data': 'A condition inside the trigger sees the same data as the first step.',
    'branch-items-stable': "Items in a branch still match its search when their turn comes, and the branch stays under Jira's limit.",
    'edits-succeed': "Edits don't fail, and editing two fields at once equals editing them in a row.",
  } as Record<AssumptionId, string>,
  fixed: ['Timing, audit log text and partial failures are not compared.', 'Other rules that react to this one are not checked.'],
  models: (m: number) => `Holds under all ${n(m)} readings of how Jira refreshes data.`,
};

export const reason: Record<UnknownReason, (component: string) => string> = {
  SCOPE_CHANGED: () => 'These versions don\'t have the same projects, actor or "Allow rule trigger" setting. We only compare rules that run in the same place, as the same user.',
  TRIGGER_CHANGED: () => "These versions start from different triggers, so we can't compare them case by case.",
  TIME_DEPENDENT: () => "Both versions use the current time, and it can change between steps. We can't tell if they produce the same text.",
  UNSUPPORTED_COMPONENT: (c) => (c ? `"${c}" isn't something we can check yet.` : "One of these steps isn't something we can check yet."),
  UNSUPPORTED_VALUE: (c) => (c ? `"${c}" has a setting we can't check yet.` : "One of these steps has a setting we can't check yet."),
  TOO_MANY_CASES: () => 'This rule has too many cases to check.',
  OUT_OF_BUDGET: () => 'This rule has too many cases to check.',
};
