// src/actions/input.ts - reads the rule a chat or an MCP client sent. What can't be read whole is an error, never a guess.
import { LIMITS, type ErrorCode } from '../../shared/contracts';
import { isRule, parseExport, type Parsed, type RuleJson } from '../../shared/envelope';
import { guard, repeatsKey } from '../validate';

export const PAGE = 'the ProofStep page (under Apps in Jira)';
export const HINT: Record<ErrorCode, string> = {
  INVALID_INPUT: 'Send the rule as a JSON string.',
  TOO_LARGE: `Rules over 60,000 characters only work in ${PAGE}. Open the export file there.`,
  NOT_A_RULE: 'Paste one rule from a Jira Automation export. It needs "trigger" and "components".',
  MORE_THAN_ONE_RULE: 'Send one rule at a time.',
  OUT_OF_BUDGET: 'Too many cases to check. Keep the original rule.',
  ENGINE_CRASH: 'This rule crashed the checker, so nothing was checked. Keep the original rule.',
  ENGINE_UNAVAILABLE: 'The checker is down, so nothing was checked. Try again later.',
  INTERNAL: 'Unexpected error, so nothing was checked. Try again.',
};
export class Fail extends Error { constructor(readonly code: ErrorCode, readonly hint = HINT[code]) { super(code); } }

export interface Input { text: string; parsed: Extract<Parsed, { ok: true }>; rule: RuleJson; repaired?: boolean }
export function read(args: Record<string, unknown>, name: string): Input {
  let text = args[name], repaired = false;
  const fail = (code: ErrorCode, hint = HINT[code]) => new Fail(code, `${name}: ${hint}`);
  if (typeof text !== 'string' || !text.trim()) throw fail('INVALID_INPUT');
  if (text.length > LIMITS.actionChars) throw fail('TOO_LARGE');
  let parsed = parseExport(text);
  if (!parsed.ok && parsed.code === 'NOT_JSON') { // Rovo's chat box turns " into curly quotes while typing. Only for text that isn't JSON as it came.
    text = (text as string).replace(/[\u201c\u201d]/g, '"');
    parsed = parseExport(text as string);
    repaired = true;
  }
  if (!parsed.ok) throw fail('NOT_A_RULE', parsed.code === 'NOT_JSON'
    ? 'This is not complete JSON. It may have been cut while copying. Do not repair it: ask for the whole rule again.' : undefined);
  if (parsed.rules.length > 1) throw fail('MORE_THAN_ONE_RULE',
    `This file has ${parsed.rules.length} rules. Send one: call again with a single entry of "rules", or open the file in ${PAGE} under Check a rewrite, pick a rule, select Edit as JSON and copy the text.`);
  const rule = parsed.rules[0];
  if (!isRule(rule)) throw fail('NOT_A_RULE');
  try { guard(parsed.root, LIMITS.actionChars); } catch { throw fail('INVALID_INPUT', 'This JSON is nested too deeply or uses a reserved key. Send the rule exactly as Jira exported it.'); }
  if (repeatsKey(text as string, parsed.root)) throw fail('INVALID_INPUT', 'This JSON has the same key twice in one object. Send the rule exactly as Jira exported it.');
  return { text: text as string, parsed, rule, repaired };
}
