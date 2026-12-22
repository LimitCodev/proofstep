import { n, rules } from './count';

export const risks = {
  title: 'Before you turn it on', none: 'We found none of the risks we look for.', limit: 'This looks for known risks in the text of the rule. No findings does not mean that the rule is safe.',
  added: 'New risks in the rewrite', times: (x: number) => (x > 1 ? ` (${n(x)} places)` : ''), severity: { high: 'High', medium: 'Medium', low: 'Low' },
  file: 'Production review', fileLead: (found: number, total: number) => `${n(found)} of ${rules(total)} ${found === 1 ? 'has' : 'have'} something to look at. This ran in your browser.`,
  inRules: (x: number) => rules(x), copy: 'Copy review note', copied: 'Copied. Paste it in the change ticket.', noteLabel: 'Review note',
};
