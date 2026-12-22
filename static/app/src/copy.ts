// Every text a person can read.
import type { AssumptionId, Outcome, Proof, RewriteId, UnknownReason, Warning } from '../../../shared/contracts';
import type { FileError } from './read';

const n = (x: number) => x.toLocaleString('en-US');
const rules = (x: number) => `${n(x)} ${x === 1 ? 'rule' : 'rules'}`;

export const VERDICT: Record<Proof['verdict'], string> = { proven: 'Same result', refuted: 'Not the same', unknown: "We can't tell" };
export const OUTCOME: Record<Outcome, string> = {
  optimized: 'Fewer steps, proven', already_minimal: 'Already minimal', kept: 'Kept: not proven', not_analyzed: 'Not analyzed',
};
export const MODEL_LIMIT = "This is a proof against our model of Jira Automation, not Atlassian's code. It doesn't cover timing, permissions or actions that fail.";

export const FILE_ERROR: Record<FileError, string> = {
  NOT_JSON: "This file isn't valid JSON. Export it again from Jira and don't edit it.",
  NOT_AN_AUTOMATION_EXPORT: "This file isn't an automation export. It has no rules in it.",
  FILE_TOO_LARGE: "This file is over 5 MB. Jira can't import files that large either.",
  NO_RULES: 'This export has no rules.',
  TOO_MANY_RULES: 'This file has more than 5,000 rules. Export fewer rules at a time.',
  TOO_DEEP: 'This file is nested too deeply for a Jira rule.',
  REPEATED_KEY: 'This file has the same key twice in one place, so we can\'t know which value counts. Export it again from Jira.',
  HAS_HIDDEN: 'Some values in this rule were replaced by a "hidden" placeholder. Use the rule as Jira exported it.',
};

export const start = {
  title: 'Change a Jira rule. Prove nothing broke.',
  tagline: 'Rovo suggests. ProofStep proves.',
  lead: 'Compare two versions of an automation rule. We look for a case where they behave differently, and show it to you.',
  check: 'Check a rewrite', samples: 'Try it with sample rules', sampleFile: 'Sample rules',
  shorter: 'Or look for fewer steps', drop: 'Drop your automation export here', choose: 'Choose file', another: 'Choose another file',
  limits: 'JSON, up to 5 MB', how: 'How to export your rules',
  steps: [
    'Go to System > Automation flows. Jira now calls rules "flows".',
    'Select More actions (…), then Export flows. You get one file with all your flows.',
    'Drop it here, or in Check a rewrite, and pick the rule you want.',
  ],
  privacy: 'Nothing is stored. URLs, tokens and headers stay in your browser.',
  admins: 'Only a Jira admin can export and import rules. You can still try the samples or check a rule someone sent you.',
};

export const check = {
  back: 'Back', title: 'Check a rewrite', lead: 'Add two versions of a rule. We look for a case where they differ.',
  side: { before: 'Original', after: 'Rewrite' },
  paste: 'Drop a file or paste JSON', chooseFile: 'Choose file', editJson: 'Edit as JSON', hideJson: 'Hide JSON', clear: 'Clear',
  json: (side: string) => `${side} rule as JSON`, file: (side: string) => `Choose a file for the ${side.toLowerCase()}`,
  ruleFor: (side: string) => `${side} rule`, filter: 'Filter by name', filterFor: (side: string) => `Filter ${side.toLowerCase()} rules by name`,
  chooseRule: 'Choose a rule', unnamed: 'Unnamed rule',
  copyLeft: 'Start from the original', check: 'Check', checking: 'Checking…',
  breakIt: 'Break it for me',
  removed: (step: string) => `We removed this step from the rewrite: ${step}.`, swapped: (a: string, b: string) => `We swapped two steps in the rewrite: ${a}, and ${b}.`,
  nowCheck: 'Select Check to see if it matters.',
  tempting: 'Load a tempting example', fixed: 'Load the fixed version',
  badJson: (line?: number) => `This isn't valid JSON${line ? ` (line ${n(line)})` : ''}.`,
  pick: (count: number) => `Choose a rule. This file has ${n(count)}.`,
  missing: { before: 'Add the original rule.', after: 'Add the rewritten rule.' },
  proven: (cases: number) => `We checked ${n(cases)} ${cases === 1 ? 'case' : 'cases'} and found no difference.`,
  identical: 'Both sides hold the same rule. Did you pick the two versions you wanted?',
  differ: 'Here is a case where they differ', dont: "Don't import this version.",
  onPurpose: 'Changed it on purpose? This is one difference. There may be others.',
  unproven: 'Treat the rewrite as unproven.', note: (t: string) => `Checker's note: ${t}.`,
  steps: (a: string, b: string) => (a === b ? `${a} steps per run in both` : `Steps per run: ${a} before, ${b} after`),
  failed: "We couldn't check these rules", failedBody: "The checker isn't available right now. Your rules weren't changed.", retry: 'Try again',
  tooLarge: 'These rules are too large to check in one go.', badInput: "The checker couldn't read one of these rules. Check that both are complete.",
  technical: 'Technical details', answer: 'Answer',
};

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

/** Jira's names for things, and the words around them. */
export const words = {
  when: 'When', onlyIf: 'Only if', if: 'If', andIf: 'And if', orIf: 'Or if', else: 'Otherwise', then: 'Then', forEach: 'For each', path: 'Choose a path',
  mark: { removed: 'Removed', added: 'Added', moved: 'Moved', changed: 'Changed' },
  field: {
    issuetype: 'work type', type: 'work type', duedate: 'due date', fixVersions: 'fix versions', fixVersion: 'fix version', statusCategory: 'status category',
    versions: 'affected versions', timeoriginalestimate: 'original estimate',
  } as Record<string, string>,
  customField: (id: string) => `custom field ${id}`,
  trigger: {
    'jira.issue.event.trigger:created': 'a work item is created', 'jira.issue.event.trigger:transitioned': 'a work item changes status',
    'jira.issue.event.trigger:commented': 'someone comments on a work item', 'jira.issue.event.trigger:updated': 'a work item is updated',
    'jira.issue.event.trigger:assigned': 'a work item is assigned', 'jira.issue.event.trigger:moved': 'a work item is moved',
    'jira.issue.event.trigger:comment_edited': 'a comment is edited', 'jira.multiple.issue.event': 'one of several work item events happens',
    'jira.incoming.webhook': 'a webhook is received', 'devops.pr.event.trigger:merged': 'a pull request is merged',
    'jira.manual.trigger.issue': 'someone runs it by hand', 'jira.proforma.form.submitted.trigger': 'a form is submitted',
    'jira.sla.threshold.trigger': 'an SLA reaches its threshold', 'jira.approval.completed.trigger': 'an approval is completed', 'cmdb.object.trigger': 'an object in Assets changes',
  } as Record<string, string>,
  condition: { 'jira.affected.services.condition': 'the affected services match', 'jira.user.condition': 'the user matches' } as Record<string, string>,
  objects: (f: string, q: string) => `the objects in ${f} match ${q}`,
  action: {
    'cmdb.lookup.objects': 'Look up objects in Assets', 'cmdb.object.create': 'Create an object in Assets', 'jira.cmdb.field.edit.attributes': 'Edit object attributes',
    'jira.issue.link': 'Link work items', 'jira.issue.clone': 'Clone the work item', 'jira.issue.delete.comment': 'Delete a comment', 'jira.worklog.add': 'Log work',
    'jira.sd.create.request': 'Create a service request', 'jira.edit.request.type': 'Edit the request type', 'jira.sd.add.customer': 'Add a customer',
    'jira.proforma.form.add.action': 'Attach a form', 'jira.auto.approve.action': 'Answer the approval', 'action.wait.for.time.duration': 'Wait',
    'rovo.invoke-agent.action': 'Use a Rovo agent', 'confluence.create-page.action': 'Create a Confluence page',
  } as Record<string, string>,
  changes: (f: string) => `${f} changes`, toStatus: (s: string) => `a work item changes status to ${s}`,
  schedule: 'the schedule says so', scheduleFor: (jql: string) => `the schedule says so, for each work item in ${jql}`, runs: (what: string) => `${what} happens`,
  jql: (q: string) => `the work item matches ${q}`, anyJql: 'the work item matches a search',
  op: {
    EQUALS: 'is', NOT_EQUAL: "isn't", NOT_EQUALS: "isn't", EMPTY: 'is empty', NOT_EMPTY: "isn't empty", ONE_OF: 'is one of', NOT_ONE_OF: "isn't one of",
    CONTAINS: 'contains', DOES_NOT_CONTAIN: "doesn't contain", GREATER_THAN: 'is more than', LESS_THAN: 'is less than',
  } as Record<string, string>,
  related: 'the related work items match', relatedAll: (what: string, q: string) => `all ${what} match ${q}`, subtasks: 'sub-tasks', relatedItems: 'related work items',
  branch: { parent: 'parent', subtasks: 'sub-task', children: 'child work item', epic: 'epic', stories: 'work item in the epic', linked: 'linked work item' } as Record<string, string>,
  branchJql: (q: string) => `work item in ${q}`, branchAny: 'related work item', branchValue: (q: string) => (q ? `value in ${q}` : 'value in a list'),
  set: (f: string, v: string) => `Set ${f} to ${v}`, clear: (f: string) => `Clear ${f}`, edit: (f: string) => `Edit ${f}`, editMore: 'Edit the work item with advanced fields',
  fromTrigger: 'the same as in the work item that started the rule', moveTo: (s: string) => `Move to ${s}`, otherStatus: 'another status',
  comment: (t: string) => `Add comment "${t}"`, log: (t: string) => `Write to the audit log "${t}"`, refetch: 'Read the work item again',
  assign: 'Assign the work item', create: 'Create a work item', email: 'Send email', emailAbout: (s: string) => `Send email "${s}"`, request: 'Send web request',
  slack: (c: string) => `Send Slack message${c ? ` to ${c}` : ''}`, variable: (v: string) => `Set variable ${v}`, lookup: (q: string) => `Look up work items in ${q}`, run: (what: string) => `Run ${what}`,
  announce: 'Jira tells other rules that the work item changed', hidden: '(hidden value)', withSettings: (a: string, s: string) => `${a}, with ${s}`, setting: (k: string, v: string) => `${k}: ${v || '(empty)'}`,
  is: (f: string, v: string) => `${f} is ${v}`, isnt: (f: string, v: string) => `${f} isn't ${v}`, or: ' or ',
  otherValue: (f: string) => `${f} has a value neither version mentions`, isEmpty: (f: string) => `${f} is empty`, isntEmpty: (f: string) => `${f} isn't empty`,
  matches: (q: string) => `The work item matches ${q}`, noMatch: (q: string) => `The work item doesn't match ${q}`, yes: (q: string) => `${q}: yes`, no: (q: string) => `${q}: no`,
  equal: (a: string, b: string) => `${a} equals ${b}`, notEqual: (a: string, b: string) => `${a} doesn't equal ${b}`,
  atLeast: (c: string) => `at least ${c}`, range: (a: string, b: string) => `${a} to ${b}`, perItem: (a: number, b: number) => `${n(a)} + ${n(b)} per item`, noCost: '—',
};
