import type { FileError } from '../read';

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
