// cli/report.ts - the result as Markdown, for a pull request or a change ticket.
import type { Finding } from '../shared/review';
import { FINDING, REVIEW_LIMIT } from '../shared/review-text';
import type { Row, Status } from './compare';

const LABEL: Record<Status, string> = { same: 'Same result', different: 'Not the same', unknown: "We can't tell", added: 'New rule', removed: 'Removed', switched: 'Turned on or off' };
const ORDER: Status[] = ['different', 'unknown', 'removed', 'added', 'switched', 'same'];
/** Rule text is written by other people: in a table it must not become a link, a mention, HTML or a new column. */
export const cell = (s: string): string => s.replace(/\s+/g, ' ').replace(/[\\`*_[\]<>|~#!]/g, (c) => `\\${c}`).replace(/@|:\/\/|www\./gi, (c) => `${c}\u200b`);

const where = (f: Finding) => (f.type ? ` (${cell(f.type)})` : '');
export const riskLines = (list: Finding[]): string[] => list.map((f) => `- **${FINDING[f.code].severity}**: ${FINDING[f.code].title}${where(f)}. ${FINDING[f.code].fix}`);

export function markdown(rows: Row[], engine: string): string {
  const sorted = [...rows].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status)), shown = sorted.filter((r) => r.status !== 'same');
  const same = rows.length - shown.length, risky = sorted.filter((r) => r.risks.length);
  return ['## ProofStep: Jira Automation rules', '', `${same} of ${rows.length} rules do the same as before.`, '',
    ...(shown.length ? ['| Rule | Result | Detail |', '| --- | --- | --- |', ...shown.map((r) => `| ${cell(r.name)} | ${LABEL[r.status]} | ${cell(r.detail)} |`), ''] : []),
    ...(risky.length ? ['### New production risks', '', ...risky.flatMap((r) => [`**${cell(r.name)}**`, ...riskLines(r.risks), '']), REVIEW_LIMIT, ''] : []),
    `Checked against our model of Jira Automation, not Atlassian's code. Engine ${engine}.`, ''].join('\n');
}
