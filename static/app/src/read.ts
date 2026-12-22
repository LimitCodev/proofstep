// Turns what the user gave us into whole rules. Nothing here leaves the browser.
import { LIMITS } from '../../../shared/contracts';
import { isRule, parseExport, type Parsed, type RuleJson } from '../../../shared/envelope';

export type FileError = 'NOT_JSON' | 'NOT_AN_AUTOMATION_EXPORT' | 'FILE_TOO_LARGE' | 'NO_RULES' | 'TOO_MANY_RULES' | 'HAS_HIDDEN' | 'TOO_DEEP' | 'REPEATED_KEY';
export interface Source { parsed: Extract<Parsed, { ok: true }>; rules: RuleJson[]; broken: number }
export type File_ = { name: string; sample: boolean; source: Source };
export type Read = { ok: true; source: Source } | { ok: false; code: FileError; line?: number };

export const HIDDEN = /~hidden:\d+~/;

const MAX_DEPTH = 100; // the same as the server
/** Counts keys. Null when the nesting is too deep. Iterative: a recursive walk overflows on hostile files. */
function countKeys(root: unknown): number | null {
  let keys = 0;
  const stack: [unknown, number][] = [[root, 1]];
  for (let top = stack.pop(); top; top = stack.pop()) {
    const [x, depth] = top;
    if (depth > MAX_DEPTH) return null;
    if (!x || typeof x !== 'object') continue;
    if (!Array.isArray(x)) keys += Object.keys(x).length;
    for (const kid of Object.values(x)) stack.push([kid, depth + 1]);
  }
  return keys;
}
/** How many keys the text spells out. More than the parsed value has means that one was written twice and JSON.parse dropped it. */
function writtenKeys(text: string): number {
  let n = 0;
  for (const m of text.matchAll(/"[^"\\]*(?:\\.[^"\\]*)*"(\s*:)?/g)) if (m[1]) n++;
  return n;
}

function errorLine(text: string): number | undefined {
  try { JSON.parse(text); } catch (e) {
    const m = String((e as Error).message), line = /line (\d+)/.exec(m)?.[1], at = /position (\d+)/.exec(m)?.[1];
    if (line) return Number(line);
    if (at) return text.slice(0, Number(at)).split('\n').length;
    if (/end of JSON|unterminated/i.test(m)) return text.split('\n').length;
  }
  return undefined;
}

export function readText(text: string): Read {
  // The same limit as for a file, counted in characters: never lets through more than a file of that size could hold.
  if (text.length > LIMITS.fileBytes) return { ok: false, code: 'FILE_TOO_LARGE' };
  const parsed = parseExport(text);
  if (!parsed.ok) return { ok: false, code: parsed.code, line: parsed.code === 'NOT_JSON' ? errorLine(text) : undefined };
  const keys = countKeys(parsed.root);
  if (keys === null) return { ok: false, code: 'TOO_DEEP' };
  if (keys !== writtenKeys(text)) return { ok: false, code: 'REPEATED_KEY' }; // we would compare one value and Jira could use the other
  // A rule copied with placeholders has lost its real URLs and tokens, so it can't be compared or imported.
  if (HIDDEN.test(text)) return { ok: false, code: 'HAS_HIDDEN' };
  if (parsed.rules.length > LIMITS.rulesPerFile) return { ok: false, code: 'TOO_MANY_RULES' };
  const rules = parsed.rules.filter(isRule);
  if (!rules.length) return { ok: false, code: 'NO_RULES' };
  return { ok: true, source: { parsed, rules, broken: parsed.rules.length - rules.length } };
}

export async function readFile(file: File): Promise<Read> {
  if (file.size > LIMITS.fileBytes) return { ok: false, code: 'FILE_TOO_LARGE' };
  return readText(await file.text());
}

export const pretty = (r: unknown): string => JSON.stringify(r, null, 2);
const bare = (n: string) => n.replace(/^(copy of\s+)+/i, '').trim().toLowerCase();
/** The other version of a rule in the same or another export: same name, also when Jira added "Copy of". */
export function sameName(rules: RuleJson[], picked: RuleJson): number | null {
  const i = rules.findIndex((r) => r !== picked && typeof r.name === 'string' && bare(r.name) === bare(String(picked.name ?? '')));
  return i < 0 ? null : i;
}
