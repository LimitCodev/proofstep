// shared/review-text.ts - what each finding of the production review means and what to do about it. The page, the tools and the CLI all use these words.
export type FindingCode = 'SECRET_IN_TEXT' | 'UNTRUSTED_TEXT_TO_AI' | 'AI_CAN_ACT' | 'MAY_LOOP' | 'SILENT_FAILURE' | 'DELETES_DATA' | 'SENDS_DATA_OUT' | 'OPEN_ENTRY_POINT';
export type Severity = 'high' | 'medium' | 'low';

export const FINDING: Record<FindingCode, { severity: Severity; title: string; why: string; fix: string }> = {
  SECRET_IN_TEXT: { severity: 'high', title: 'A password or token seems to be written in the rule',
    why: 'Anyone who can open or export the rule can read it.', fix: 'Replace it with a connection or a hidden header, and revoke the old one.' },
  UNTRUSTED_TEXT_TO_AI: { severity: 'high', title: 'Text written by other people reaches an AI agent',
    why: 'Whoever writes that text can try to give the agent instructions (prompt injection).', fix: 'Tell the agent to treat it as data, keep its actions off, and have a person check the result.' },
  AI_CAN_ACT: { severity: 'medium', title: 'An AI agent may act on its own',
    why: 'The rule lets the agent run actions, not only answer.', fix: 'Turn the setting off, or limit what the agent can do.' },
  MAY_LOOP: { severity: 'medium', title: 'The rule may start itself again',
    why: 'It performs the action that it listens to, and "Allow rule trigger" is on.', fix: 'Turn off "Allow rule trigger", or add a condition that is false on the second run.' },
  SILENT_FAILURE: { severity: 'medium', title: 'Nobody is told when the rule fails',
    why: 'Error notices are off, so a broken rule can go unnoticed.', fix: 'Set "Notify on error" to the first error.' },
  DELETES_DATA: { severity: 'medium', title: 'The rule deletes something',
    why: 'It may not be possible to undo it.', fix: 'Try it on a copy first, with the narrowest condition you can.' },
  SENDS_DATA_OUT: { severity: 'low', title: 'The rule sends a web request',
    why: 'Work item data can leave Jira.', fix: 'Check that the address is yours and that the body has only what it needs.' },
  OPEN_ENTRY_POINT: { severity: 'low', title: 'A web request can start the rule',
    why: 'Whoever has the address and its secret can start it with their own data.', fix: 'Keep the secret private, and check the data before acting on it.' },
};
const RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
export const bySeverity = (a: FindingCode, b: FindingCode): number => RANK[FINDING[a].severity] - RANK[FINDING[b].severity];
export const REVIEW_LIMIT = 'This looks for known risks in the text of the rule. No findings does not mean that the rule is safe.';
